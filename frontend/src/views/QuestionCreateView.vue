<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch, watchEffect } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { Message } from '@arco-design/web-vue'
import type { FieldRule, FormInstance } from '@arco-design/web-vue'
import { IconCheck } from '@arco-design/web-vue/es/icon'
import '@arco-design/web-vue/es/message/style/css.js'
import HomeMascot from '../components/home/HomeMascot.vue'
import IntakeChoiceStage from '../components/question/IntakeChoiceStage.vue'
import ImageIntakeStage from '../components/question/image/ImageIntakeStage.vue'
import ImageBatchOutput from '../components/question/image/ImageBatchOutput.vue'
import QuestionWeekBars from '../components/question/QuestionWeekBars.vue'
import MathEditor from '../components/question/MathEditor.vue'
import QuestionSourceImage from '../components/question/QuestionSourceImage.vue'
import DraftRestoreBar from '../components/common/DraftRestoreBar.vue'
import ErrorState from '../components/common/ErrorState.vue'
import LoadingSkeleton from '../components/common/LoadingSkeleton.vue'
import BlankEditor from '../components/question/editor/BlankEditor.vue'
import ChoiceEditor from '../components/question/editor/ChoiceEditor.vue'
import LatexToolbar from '../components/question/editor/LatexToolbar.vue'
import QuestionPreview from '../components/question/editor/QuestionPreview.vue'
import {
  analyzeQuestion,
  createQuestion,
  generateQuestions,
  getQuestion,
  listAllQuestions,
  updateQuestion,
} from '../api/questions'
import { listSubjects } from '../api/subjects'
import { buildShelfBooks } from '../utils/questionBooks'
import { buildWeekBars, masterySegments, pickWeakestBook } from '../utils/questionStats'
import { formatStatsTime } from '../utils/stats'
import { normalizeApiError } from '../api/errors'
import {
  createDefaultChoiceOptions,
  insertLatexTemplate,
  optionLabel,
  syncBlankAnswers,
  toBlankAnswers,
  toChoiceOptions,
  validateBlankAnswers,
  validateChoiceOptions,
} from '../utils/questionEditor'
import type { BlankAnswerDraft } from '../utils/questionEditor'
import { formatDraftClockTime } from '../utils/draft'
import type { QuestionDraftContent } from '../utils/draft'
import { useQuestionDraft } from '../composables/useQuestionDraft'
import { clearOrbStatus, setOrbStatus, type OrbStatus } from '../composables/useOrbStatus'
import { useAuthStore } from '../stores/auth'
import { questionTypeLabel } from '../utils/question'
import type {
  Question,
  QuestionBlank,
  QuestionCreate,
  QuestionCreateResult,
  QuestionDetail,
  QuestionListItem,
  QuestionOption,
  QuestionType,
  QuestionUpdate,
} from '../api/types'

const MAX_CONTENT_LENGTH = 5000
const MAX_TAGS = 10
const IMAGE_BATCH_STORAGE_KEY = 'bababoi:image-batch'
const SUBJECTS = ['高等数学', '线性代数', '概率论与数理统计', '大学物理']
const SUBJECT_DIRECTORY_EXCLUDED = new Set(['待分类', '待分析'])
const PRODUCE_TYPES: Array<{ value: QuestionType; label: string }> = [
  { value: 'solve', label: '解答题' },
  { value: 'choice', label: '选择题' },
  { value: 'blank', label: '填空题' },
]

const router = useRouter()
const route = useRoute()
const auth = useAuthStore()
const formRef = ref<FormInstance>()
const submitting = ref(false)
type StemViewMode = 'edit' | 'split' | 'preview'
const viewMode = ref<StemViewMode>('edit')
const isWideEditor = ref(false)
let wideEditorQuery: MediaQueryList | null = null
const intakeMode = ref<'text' | 'image' | null>(null)

const errorMessage = ref('')
const attemptedSubmit = ref(false)
const choiceCorrectLabel = ref('')
const validationSummary = ref<string[]>([])
const validationFields = ref<string[]>([])
const errorSummaryRef = ref<HTMLElement | null>(null)
const structureErrorRef = ref<HTMLElement | null>(null)
const continueDraftButton = ref<HTMLButtonElement | null>(null)
const conflictPanelRef = ref<HTMLElement | null>(null)
const restoreBarRef = ref<InstanceType<typeof DraftRestoreBar> | null>(null)
const saveBarSentinel = ref<HTMLElement | null>(null)
const showMobileSaveBar = ref(false)
const editingQuestion = ref<QuestionDetail | null>(null)
let saveBarObserver: IntersectionObserver | null = null
const editLoading = ref(false)
const editLoadError = ref('')
const editLoadErrorCode = ref('')

const FIELD_FOCUS_ORDER = ['subject', 'content_md', 'tags', 'answer_md', 'explanation_md'] as const

const pageDescription = computed(() => {
  if (editingQuestion.value) {
    return '修改题干、答案、解析、题型与标签；保存后会更新原题，不会自动重新分析。'
  }
  if (createStage.value === 'analyzing') {
    return analysisDone.value
      ? '分析已完成。点「查看结果」展开题目信息、答案与解析。'
      : '题目已保存。AI 正在补全题目信息、答案与解析，完成后可以查看产出。'
  }
  if (createStage.value === 'produced') {
    return 'AI 已完成分析。学科、知识点与题型可以修改，改完保存即生效。'
  }
  if (createStage.value === 'batch') {
    return batchSettled.value
      ? `本批 ${imageBatchResults.value.length} 道题已全部处理，逐题查看答案与解析，或勾选后批量生成相似题。`
      : `本批 ${imageBatchResults.value.length} 道题已分别保存，AI 正在逐题分析，完成后会展示每道题的答案与解析。`
  }
  if (intakeMode.value === 'image') {
    return '上传或拍摄图片，确认裁剪后逐条核对 AI 提取的题目；保存后自动创建分析任务。'
  }
  return '写下题干，提交后 AI 会补全答案、解析和考点分析；相似题在产出页按需生成。'
})

const pageTitle = computed(() => (editingQuestion.value ? '编辑错题' : '录入错题'))

const editingId = computed<number | null>(() => {
  if (route.name !== 'question-edit') return null
  const raw = route.params.id
  const value = Array.isArray(raw) ? raw[0] : raw
  if (!value) return null
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) && parsed > 0 && String(parsed) === value ? parsed : null
})

const isEditing = computed(() => editingId.value !== null)

const heroItems = ref<QuestionListItem[]>([])
const heroTotal = ref(0)
const heroReady = ref(false)
const heroWeek = computed(() => buildWeekBars(heroItems.value))
const heroRecentCount = computed(() => heroWeek.value.reduce((sum, day) => sum + day.count, 0))
const heroUpdated = computed(() => {
  const latest = heroItems.value[0]
  return latest ? formatStatsTime(latest.created_at) : '暂无记录'
})
const heroBooks = computed(() => buildShelfBooks(heroItems.value, heroTotal.value))
const subjectDirectory = ref<string[]>([])
const heroWeakest = computed(() => pickWeakestBook(heroBooks.value))
const heroSegments = computed(() => (heroWeakest.value ? masterySegments(heroWeakest.value) : null))
const summaryChars = computed(() => form.content_md.trim().length)

async function loadHeroStats(): Promise<void> {
  try {
    const result = await listAllQuestions({ sort: 'created_at_desc' })
    heroItems.value = result.items
    heroTotal.value = result.total
    heroReady.value = true
  } catch {
    heroReady.value = false
  }
}

async function loadSubjectDirectory(): Promise<void> {
  try {
    const directory = await listSubjects()
    subjectDirectory.value = directory.items
      .map((subject) => subject.name)
      .filter((name) => name && !SUBJECT_DIRECTORY_EXCLUDED.has(name))
  } catch {
    subjectDirectory.value = []
  }
}

const form = reactive({
  subject: '',
  question_type: 'solve' as QuestionType,
  content_md: '',
  answer_md: '',
  explanation_md: '',
  tags: [] as string[],
  options: createDefaultChoiceOptions(),
  blanks: [] as BlankAnswerDraft[],
})

function formFingerprint(): string {
  return JSON.stringify({
    subject: form.subject,
    question_type: form.question_type,
    content_md: form.content_md,
    answer_md: form.answer_md,
    explanation_md: form.explanation_md,
    tags: form.tags,
    options: form.options,
    blanks: form.blanks,
    choice: choiceCorrectLabel.value,
  })
}

const {
  status: draftStatus,
  savedAt: draftSavedAt,
  errorMessage: draftErrorMessage,
  conflict: draftConflict,
  candidate: draftCandidate,
  candidateVisible: draftCandidateVisible,
  hasHiddenCandidate: hasHiddenDraftCandidate,
  hasDraft: hasDraftContent,
  blockedReason: draftBlockedReason,
  loading: draftLoading,
  resolvingConflict,
  busy: draftBusy,
  restore: restoreDraft,
  dismissRestore: dismissDraftRestore,
  showRestore: showDraftRestore,
  discard: discardDraft,
  retry: retryDraft,
  resolveConflict: resolveDraftConflict,
  prepareSubmit: prepareDraftSubmit,
  cancelSubmit: cancelDraftSubmit,
  clearAfterSubmit: clearDraftAfterSubmit,
  reopen: reopenDraft,
} = useQuestionDraft({
  content: () => ({
    subject: form.subject,
    question_type: form.question_type,
    content_md: form.content_md,
    answer_md: form.answer_md,
    explanation_md: form.explanation_md,
    tags: [...form.tags],
    options: form.options.map((option) => ({ content_md: option.content_md })),
    blanks: form.blanks.map((blank) => ({ answer_md: blank.answer_md })),
    choice_correct_label: choiceCorrectLabel.value,
  }),
  userId: () => auth.user?.id ?? null,
  applyContent: applyDraftContent,
  enabled: () => !isEditing.value && intakeMode.value === 'text',
})

const draftStatusText = computed(() => {
  if (draftLoading.value) return '正在读取草稿…'
  if (draftConflict.value) return '草稿版本冲突，请选择保留哪一份'

  if (draftCandidate.value) {
    return draftCandidateVisible.value ? '草稿待恢复或丢弃' : '仅本地保存 · 草稿待处理'
  }

  switch (draftStatus.value) {
    case 'pending':
    case 'saving':
      return '正在保存…'
    case 'saved':
      return draftSavedAt.value
        ? `草稿已保存 ${formatDraftClockTime(draftSavedAt.value)}`
        : '草稿已保存'
    case 'local-only':
      return '仅本地保存'
    case 'error':
      return '仅本地保存 · 同步失败'
    default:
      return '输入后自动保存草稿'
  }
})

const draftStatusTone = computed<'idle' | 'live' | 'success' | 'warning' | 'danger'>(() => {
  if (draftLoading.value) return 'idle'
  if (draftConflict.value || draftStatus.value === 'error') return 'danger'
  if (draftCandidate.value || draftStatus.value === 'local-only') return 'warning'
  if (draftStatus.value === 'pending' || draftStatus.value === 'saving') return 'live'
  if (draftStatus.value === 'saved') return 'success'
  return 'idle'
})

type CreateStage = 'edit' | 'analyzing' | 'produced' | 'batch'

const createStage = ref<CreateStage>('edit')
const producedQuestion = ref<QuestionDetail | null>(null)
const imageBatchResults = ref<QuestionCreateResult[]>([])
const batchSettled = ref(false)
const imageBatchDirty = ref(false)
const editBaseline = ref('')
const analysisQuestionId = ref<number | null>(null)
const analysisTaskId = ref<number | null>(null)
const analysisPercent = ref(0)
const analysisElapsed = ref(0)
const analysisDone = ref(false)
const analysisErrorText = ref('')
const analysisLog = ref<Array<{ time: string; text: string }>>([])
const analysisSectionRef = ref<HTMLElement | null>(null)
const produceSectionRef = ref<HTMLElement | null>(null)
const produceEditing = ref(false)
const produceSaving = ref(false)
const produceSubject = ref('')
const produceType = ref<QuestionType>('solve')
const produceContent = ref('')
const produceAnswer = ref('')
const produceExplanation = ref('')
const produceOptions = ref<ReturnType<typeof createDefaultChoiceOptions>>([])
const produceBlanks = ref<BlankAnswerDraft[]>([])
const produceCorrectLabel = ref('')
const produceTags = ref<string[]>([])
const produceTagInput = ref('')
const generatingSimilar = ref(false)
const similarSubmitted = ref(false)
const similarPolling = ref(false)
const generatedPreview = ref<QuestionDetail['generated_questions'] | null>(null)
let similarPollTimer: ReturnType<typeof setInterval> | null = null
let similarPollStartedAt = 0

let analysisPollTimer: ReturnType<typeof setInterval> | null = null
let analysisTickTimer: ReturnType<typeof setInterval> | null = null
let analysisStartedAt = 0
let analysisLastStatus = ''
let analysisPollInFlight = false
let analysisPollFailures = 0
let analysisRunToken = 0
const ANALYSIS_TIMEOUT_MS = 180_000
const ANALYSIS_MAX_POLL_FAILURES = 5

const ANALYSIS_STAGES = [
  { name: '读取题目原文，整理题面', doneAt: 12 },
  { name: '识别知识点与题目信息', doneAt: 38 },
  { name: '生成答案与详细解析', doneAt: 96 },
]

const analysisStages = computed(() =>
  ANALYSIS_STAGES.map((stage, index) => {
    const start = index === 0 ? 0 : ANALYSIS_STAGES[index - 1]!.doneAt
    const done = analysisPercent.value >= stage.doneAt
    const active = !done && analysisPercent.value >= start
    return { name: stage.name, state: done ? 'done' : active ? 'active' : 'waiting' }
  }),
)

const displaySubject = computed(() => producedQuestion.value?.subject || form.subject || '待选学科')
const displayTypeLabel = computed(() => {
  if (producedQuestion.value) return questionTypeLabel(producedQuestion.value.question_type)
  if (isEditing.value) return questionTypeLabel(form.question_type)
  return '待分析'
})
const displayChars = computed(() =>
  producedQuestion.value ? producedQuestion.value.content_md.trim().length : summaryChars.value,
)
const displayTags = computed(() =>
  producedQuestion.value ? producedQuestion.value.tags.length : form.tags.length,
)
const subjectOptions = computed(() => {
  const current = produceSubject.value
  return Array.from(
    new Set([...(current ? [current] : []), ...subjectDirectory.value, ...SUBJECTS]),
  )
})
const editSubjectOptions = computed(() => {
  const current = form.subject
  return Array.from(
    new Set([...(current ? [current] : []), ...subjectDirectory.value, ...SUBJECTS]),
  )
})
const produceCorrectLabelModel = computed({
  get: () => produceCorrectLabel.value,
  set: (label: string) => {
    produceCorrectLabel.value = label
    if (label) produceAnswer.value = `选 ${label}`
  },
})
const produceDirty = computed(() => {
  const question = producedQuestion.value
  if (!question) return false
  return (
    produceSubject.value !== question.subject ||
    produceType.value !== question.question_type ||
    produceContent.value.trim() !== question.content_md.trim() ||
    produceAnswer.value !== (question.answer_md ?? '') ||
    produceExplanation.value !== (question.explanation_md ?? '') ||
    produceTags.value.join('\u0000') !== question.tags.map((tag) => tag.name).join('\u0000') ||
    JSON.stringify(produceOptions.value) !== JSON.stringify(optionsToDrafts(question.options)) ||
    JSON.stringify(produceBlanks.value) !== JSON.stringify(blanksToDrafts(question.blanks))
  )
})
const generatedCount = computed(
  () => generatedPreview.value?.length ?? producedQuestion.value?.generated_questions.length ?? 0,
)
const produceOptionRows = computed(() =>
  produceOptions.value
    .map((option, index) => ({ label: optionLabel(index), content_md: option.content_md }))
    .filter((row) => row.content_md.trim()),
)
const sourceImagePath = computed(() => {
  const question = producedQuestion.value
  return question?.source_type === 'image' && question.image_path ? question.image_path : null
})

const draftStatusHint = computed(() => {
  if (draftConflict.value) return ''
  if (draftStatus.value === 'error' && draftErrorMessage.value) return draftErrorMessage.value
  if (draftStatus.value === 'local-only' && draftErrorMessage.value) {
    return draftErrorMessage.value
  }
  if (draftBlockedReason.value && !draftCandidateVisible.value) {
    return '恢复或丢弃草稿后才会同步服务端'
  }
  return ''
})

const showDraftRetry = computed(
  () =>
    draftStatus.value === 'error' &&
    Boolean(draftErrorMessage.value) &&
    !draftCandidate.value &&
    !draftConflict.value,
)

const draftConflictTime = computed(() =>
  draftConflict.value ? formatDraftClockTime(draftConflict.value.updated_at) : '',
)

const showDraftActions = computed(
  () =>
    showDraftRetry.value ||
    hasHiddenDraftCandidate.value ||
    (hasDraftContent.value && !draftCandidateVisible.value),
)

function applyDraftContent(content: QuestionDraftContent): void {
  form.subject = content.subject
  form.question_type = content.question_type
  form.content_md = content.content_md
  form.answer_md = content.answer_md
  form.explanation_md = content.explanation_md
  form.tags = [...content.tags]
  form.options =
    content.options.length > 0
      ? content.options.map((option) => ({ content_md: option.content_md }))
      : createDefaultChoiceOptions()
  form.blanks = content.blanks.map((blank) => ({ answer_md: blank.answer_md }))
  choiceCorrectLabel.value = resolveCorrectLabel(content)
  viewMode.value = 'edit'
  intakeMode.value = 'text'
}

function resolveCorrectLabel(content: QuestionDraftContent): string {
  if (content.choice_correct_label) return content.choice_correct_label
  return correctLabelFromAnswer(content.answer_md)
}

function correctLabelFromAnswer(answer: string): string {
  const match = /^选\s*([A-F])/i.exec(answer.trim())
  return match ? match[1].toUpperCase() : ''
}

function optionsToDrafts(
  options: QuestionOption[] | null,
): ReturnType<typeof createDefaultChoiceOptions> {
  if (!options || options.length === 0) return createDefaultChoiceOptions()
  return options.map((option) => ({ content_md: option.content_md }))
}

function blanksToDrafts(blanks: QuestionBlank[] | null): BlankAnswerDraft[] {
  return (blanks ?? []).map((blank) => ({ answer_md: blank.answer_md }))
}

async function loadEditingQuestion(): Promise<void> {
  const id = editingId.value
  if (id === null) {
    editLoadError.value = '错题编号不正确'
    return
  }

  editLoading.value = true
  editLoadError.value = ''
  editLoadErrorCode.value = ''

  try {
    const detail = await getQuestion(id)
    editingQuestion.value = detail
    form.subject = detail.subject
    form.question_type = detail.question_type
    form.content_md = detail.content_md
    form.answer_md = detail.answer_md ?? ''
    form.explanation_md = detail.explanation_md ?? ''
    form.tags = detail.tags.map((tag) => tag.name)
    form.options = optionsToDrafts(detail.options)
    form.blanks = blanksToDrafts(detail.blanks)
    choiceCorrectLabel.value = correctLabelFromAnswer(detail.answer_md ?? '')
    viewMode.value = 'edit'
    intakeMode.value = 'text'
    editBaseline.value = formFingerprint()
  } catch (cause) {
    const apiError = normalizeApiError(cause)
    editLoadError.value = apiError.message
    editLoadErrorCode.value = apiError.code
  } finally {
    editLoading.value = false
  }
}

function buildStructuralPayload(): Pick<QuestionUpdate, 'question_type' | 'options' | 'blanks'> {
  return {
    question_type: form.question_type,
    options: form.question_type === 'choice' ? toChoiceOptions(form.options) : null,
    blanks: form.question_type === 'blank' ? toBlankAnswers(form.blanks) : null,
  }
}

function structureChanged(): boolean {
  const original = editingQuestion.value
  if (!original) return false
  const payload = buildStructuralPayload()
  return (
    payload.question_type !== original.question_type ||
    JSON.stringify(payload.options ?? null) !== JSON.stringify(original.options ?? null) ||
    JSON.stringify(payload.blanks ?? null) !== JSON.stringify(original.blanks ?? null)
  )
}

function structureSaved(updated: Question | null): boolean {
  if (!updated) return false
  const payload = buildStructuralPayload()
  return (
    payload.question_type === updated.question_type &&
    JSON.stringify(payload.options ?? null) === JSON.stringify(updated.options ?? null) &&
    JSON.stringify(payload.blanks ?? null) === JSON.stringify(updated.blanks ?? null)
  )
}

function fieldHasError(field: string): boolean {
  return validationFields.value.includes(field)
}

function fieldAria(field: string, extraId?: string): string | undefined {
  const ids: string[] = []
  if (extraId) ids.push(extraId)
  if (validationSummary.value.length > 0 && fieldHasError(field)) {
    ids.push('create-error-summary')
  }
  return ids.length > 0 ? ids.join(' ') : undefined
}

function focusField(fieldId: string): void {
  if (typeof document === 'undefined') return

  const root = document.getElementById(fieldId)
  if (!root) return

  const nested =
    root.querySelector<HTMLElement>('input, textarea, select') ??
    root.querySelector<HTMLElement>('[tabindex], .arco-select-view, .arco-input-tag')
  const target = root.matches('input, textarea, select, button, [tabindex]')
    ? root
    : (nested ?? root)

  target.focus({ preventScroll: true })
  target.scrollIntoView({ behavior: 'smooth', block: 'center' })
}

const structureError = computed(() => {
  if (form.question_type === 'choice') return validateChoiceOptions(form.options)
  if (form.question_type === 'blank') return validateBlankAnswers(form.content_md, form.blanks)
  return null
})

const correctLabelModel = computed({
  get: () => choiceCorrectLabel.value,
  set: (label: string) => {
    choiceCorrectLabel.value = label
    if (label) form.answer_md = `选 ${label}`
  },
})

watch(
  () => form.options.length,
  () => {
    if (!choiceCorrectLabel.value) return

    const exists = form.options.some(
      (_option, position) => optionLabel(position) === choiceCorrectLabel.value,
    )
    if (exists) return

    const staleLabel = choiceCorrectLabel.value
    choiceCorrectLabel.value = ''
    if (form.answer_md.trim() === `选 ${staleLabel}`) form.answer_md = ''
  },
)

watch(
  () => form.answer_md,
  (value) => {
    if (!choiceCorrectLabel.value) return
    if (value.trim() === `选 ${choiceCorrectLabel.value}`) return
    choiceCorrectLabel.value = ''
  },
)

const rules: Record<string, FieldRule[]> = {
  subject: [{ required: true, message: '请选择学科' }],
  content_md: [
    {
      validator: (value, callback) => {
        if (typeof value !== 'string' || value.trim().length === 0) callback('请输入题干')
        else callback()
      },
    },
    { maxLength: MAX_CONTENT_LENGTH, message: '题干不能超过 5000 个字符' },
  ],
  answer_md: [{ maxLength: MAX_CONTENT_LENGTH, message: '答案不能超过 5000 个字符' }],
  explanation_md: [{ maxLength: MAX_CONTENT_LENGTH, message: '解析不能超过 5000 个字符' }],
  tags: [
    {
      validator: (value, callback) => {
        const tags = Array.isArray(value) ? value : []
        if (tags.length > MAX_TAGS) callback(`最多添加 ${MAX_TAGS} 个标签`)
        else callback()
      },
    },
  ],
}

function normalizedTags(): string[] {
  const seen = new Set<string>()
  const tags: string[] = []

  for (const rawTag of form.tags) {
    const tag = rawTag.trim()
    if (!tag || seen.has(tag)) continue
    seen.add(tag)
    tags.push(tag)
    if (tags.length >= MAX_TAGS) break
  }

  return tags
}

function clockStamp(): string {
  const now = new Date()
  const part = (value: number): string => String(value).padStart(2, '0')
  return `${part(now.getHours())}:${part(now.getMinutes())}:${part(now.getSeconds())}`
}

function pushAnalysisLog(text: string): void {
  analysisLog.value = [...analysisLog.value, { time: clockStamp(), text }].slice(-6)
}

function stopAnalysisTimers(): void {
  analysisRunToken += 1
  if (analysisPollTimer !== null) {
    clearInterval(analysisPollTimer)
    analysisPollTimer = null
  }
  if (analysisTickTimer !== null) {
    clearInterval(analysisTickTimer)
    analysisTickTimer = null
  }
}

function startCreateAnalysis(questionId: number, taskId: number): void {
  stopAnalysisTimers()
  createStage.value = 'analyzing'
  analysisQuestionId.value = questionId
  analysisTaskId.value = taskId
  analysisPercent.value = 6
  analysisElapsed.value = 0
  analysisErrorText.value = ''
  analysisDone.value = false
  analysisLastStatus = ''
  analysisPollInFlight = false
  analysisPollFailures = 0
  analysisLog.value = []
  pushAnalysisLog('题目已保存，分析任务已入队')
  analysisStartedAt = Date.now()

  analysisTickTimer = setInterval(() => {
    analysisElapsed.value = Math.floor((Date.now() - analysisStartedAt) / 1000)
    if (analysisErrorText.value) return
    const step = analysisPercent.value < 60 ? 2.2 : 0.7
    analysisPercent.value = Math.min(92, analysisPercent.value + step)
  }, 500)

  analysisPollTimer = setInterval(() => {
    void pollAnalysisOnce()
  }, 1200)

  void nextTick(() => {
    analysisSectionRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

async function pollAnalysisOnce(): Promise<void> {
  const id = analysisQuestionId.value
  if (!id || createStage.value !== 'analyzing' || analysisPollInFlight) return
  if (Date.now() - analysisStartedAt > ANALYSIS_TIMEOUT_MS) {
    failCreateAnalysis('分析超时，请稍后重试')
    return
  }

  const runToken = analysisRunToken
  analysisPollInFlight = true
  try {
    const detail = await getQuestion(id, { includeGenerated: true })
    if (runToken !== analysisRunToken || createStage.value !== 'analyzing') return
    analysisPollFailures = 0
    const task =
      detail.tasks.find((item) => item.id === analysisTaskId.value) ??
      detail.tasks.find((item) => item.stage === 'analysis')
    if (!task) return

    if (task.status !== analysisLastStatus) {
      analysisLastStatus = task.status
      if (task.status === 'running') pushAnalysisLog('AI 正在分析题干…')
    }

    if (task.status === 'done') {
      finishCreateAnalysis(detail)
      return
    }
    if (task.status === 'failed' || task.status === 'canceled') {
      failCreateAnalysis(task.error_message || '分析失败，请重试')
    }
  } catch {
    if (runToken !== analysisRunToken) return
    // 单次网络抖动不立刻判死；连续失败到上限才交给用户重试。
    analysisPollFailures += 1
    if (analysisPollFailures >= ANALYSIS_MAX_POLL_FAILURES) {
      failCreateAnalysis('无法获取分析进度，请检查网络后重试')
    }
  } finally {
    if (runToken === analysisRunToken) analysisPollInFlight = false
  }
}

function finishCreateAnalysis(detail: QuestionDetail): void {
  stopAnalysisTimers()
  analysisPercent.value = 100
  producedQuestion.value = detail
  generatedPreview.value = null
  initProduceFields(detail)
  pushAnalysisLog('分析完成，答案与解析已写回题目')
  analysisDone.value = true
  void loadHeroStats()
  void loadSubjectDirectory()
}

function showProducedResult(): void {
  if (!producedQuestion.value) return
  createStage.value = 'produced'
  void nextTick(() => {
    produceSectionRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

function failCreateAnalysis(message: string): void {
  stopAnalysisTimers()
  analysisErrorText.value = message
}

async function submitTextAnalysis(): Promise<void> {
  if (submitting.value) return
  const content = form.content_md.trim()
  if (!content) {
    Message.warning('先写题干再提交分析')
    viewMode.value = 'edit'
    return
  }

  submitting.value = true
  errorMessage.value = ''
  if (!isEditing.value) prepareDraftSubmit()

  try {
    const result = await createQuestion({
      subject: '待分析',
      question_type: 'solve',
      source_type: 'text',
      content_md: content,
      tags: normalizedTags(),
    })
    await clearDraftAfterSubmit()
    form.subject = ''
    startCreateAnalysis(result.question.id, result.task_id)
    void loadHeroStats()
    Message.success('已提交分析')
  } catch (cause) {
    cancelDraftSubmit()
    errorMessage.value = normalizeApiError(cause).message
  } finally {
    submitting.value = false
  }
}

async function retryCreateAnalysis(): Promise<void> {
  const id = analysisQuestionId.value
  if (!id) return
  try {
    const { task_id } = await analyzeQuestion(id)
    startCreateAnalysis(id, task_id)
  } catch (cause) {
    Message.error(normalizeApiError(cause).message)
  }
}

function initProduceFields(detail: QuestionDetail): void {
  produceSubject.value = detail.subject || '待分析'
  produceType.value = detail.question_type
  produceContent.value = detail.content_md
  produceAnswer.value = detail.answer_md ?? detail.analysis?.answer_md ?? ''
  produceExplanation.value = detail.explanation_md ?? detail.analysis?.explanation_md ?? ''
  produceOptions.value = optionsToDrafts(detail.options)
  produceBlanks.value = blanksToDrafts(detail.blanks)
  produceCorrectLabel.value = correctLabelFromAnswer(detail.answer_md ?? '')
  produceTags.value = detail.tags.map((tag) => tag.name)
  produceTagInput.value = ''
  produceEditing.value = false
}

function setProduceType(type: QuestionType): void {
  produceType.value = type
  if (type === 'choice' && produceOptions.value.length === 0) {
    produceOptions.value = createDefaultChoiceOptions()
  }
  if (type === 'blank' && produceBlanks.value.length === 0) {
    produceBlanks.value = syncBlankAnswers(produceContent.value, [])
  }
}

async function saveProduceEdits(): Promise<void> {
  const question = producedQuestion.value
  if (!question || produceSaving.value) return

  produceSaving.value = true
  try {
    const updated = await updateQuestion(question.id, {
      subject: produceSubject.value.trim() || question.subject,
      question_type: produceType.value,
      content_md: produceContent.value.trim() || question.content_md,
      answer_md: produceAnswer.value.trim() || null,
      explanation_md: produceExplanation.value.trim() || null,
      tags: produceTags.value,
      options: produceType.value === 'choice' ? toChoiceOptions(produceOptions.value) : null,
      blanks: produceType.value === 'blank' ? toBlankAnswers(produceBlanks.value) : null,
    })
    producedQuestion.value = { ...question, ...updated, tags: updated.tags }
    initProduceFields(producedQuestion.value)
    Message.success('修改已保存')
    void loadHeroStats()
  } catch (cause) {
    Message.error(normalizeApiError(cause).message)
  } finally {
    produceSaving.value = false
  }
}

function addProduceTag(): void {
  const tag = produceTagInput.value.trim()
  if (!tag) return
  if (produceTags.value.includes(tag)) {
    produceTagInput.value = ''
    return
  }
  if (produceTags.value.length >= MAX_TAGS) {
    Message.warning(`最多 ${MAX_TAGS} 个知识点`)
    return
  }
  produceTags.value = [...produceTags.value, tag]
  produceTagInput.value = ''
}

function removeProduceTag(name: string): void {
  produceTags.value = produceTags.value.filter((tag) => tag !== name)
}

function stopSimilarPolling(): void {
  if (similarPollTimer !== null) {
    window.clearInterval(similarPollTimer)
    similarPollTimer = null
  }
  similarPolling.value = false
}

async function pollGeneratedQuestions(): Promise<boolean> {
  const question = producedQuestion.value
  if (!question) return true

  try {
    const detail = await getQuestion(question.id, { includeGenerated: true })
    const generated = detail.generated_questions ?? []
    if (generated.length > 0) {
      generatedPreview.value = generated
      if (!produceEditing.value) {
        producedQuestion.value = { ...question, generated_questions: generated }
      }
    }
    return generated.length >= 3
  } catch {
    return false
  }
}

function startSimilarPolling(): void {
  stopSimilarPolling()
  similarPolling.value = true
  similarPollStartedAt = Date.now()
  void pollGeneratedQuestions()
  similarPollTimer = window.setInterval(() => {
    void (async () => {
      if (await pollGeneratedQuestions()) {
        stopSimilarPolling()
        return
      }
      if (Date.now() - similarPollStartedAt > 90_000) {
        stopSimilarPolling()
        similarSubmitted.value = false
        Message.warning('相似题还在生成，可稍后到任务中心查看，或重新提交')
      }
    })()
  }, 2_000)
}

async function generateSimilarQuestions(): Promise<void> {
  const question = producedQuestion.value
  if (!question || generatingSimilar.value) return

  generatingSimilar.value = true
  try {
    await generateQuestions(question.id)
    similarSubmitted.value = true
    startSimilarPolling()
    Message.success('已提交 3 道相似题生成，完成后会自动显示')
  } catch (cause) {
    Message.error(normalizeApiError(cause).message)
  } finally {
    generatingSimilar.value = false
  }
}

function continueEntryFlow(): void {
  stopAnalysisTimers()
  stopSimilarPolling()
  createStage.value = 'edit'
  producedQuestion.value = null
  analysisQuestionId.value = null
  analysisTaskId.value = null
  analysisPercent.value = 0
  analysisElapsed.value = 0
  analysisErrorText.value = ''
  analysisDone.value = false
  analysisLog.value = []
  similarSubmitted.value = false
  similarPolling.value = false
  generatedPreview.value = null
  generatingSimilar.value = false
  intakeMode.value = null
  imageBatchResults.value = []
  batchSettled.value = false
  clearStoredImageBatch()
  form.subject = ''
  form.content_md = ''
  form.answer_md = ''
  form.explanation_md = ''
  form.tags = []
  form.options = createDefaultChoiceOptions()
  form.blanks = []
  reopenDraft()
  if (route.query.resume) void router.replace({ path: '/questions/new' })
  window.scrollTo({ top: 0, behavior: 'smooth' })
  void loadHeroStats()
}

function goTaskCenter(): void {
  void router.push('/tasks')
}

function handleImageCreated(results: QuestionCreateResult[]): void {
  if (results.length === 0) return

  if (results.length === 1) {
    const first = results[0]!
    imageBatchResults.value = []
    batchSettled.value = false
    clearStoredImageBatch()
    startCreateAnalysis(first.question.id, first.task_id)
    void loadHeroStats()
    return
  }

  stopAnalysisTimers()
  imageBatchResults.value = results
  batchSettled.value = false
  createStage.value = 'batch'
  storeImageBatch(results)
  void loadHeroStats()
}

function storeImageBatch(results: QuestionCreateResult[]): void {
  try {
    sessionStorage.setItem(IMAGE_BATCH_STORAGE_KEY, JSON.stringify(results))
  } catch {
    // 存储不可用时只影响跨页返回，不影响本页批次流程。
  }
}

function clearStoredImageBatch(): void {
  try {
    sessionStorage.removeItem(IMAGE_BATCH_STORAGE_KEY)
  } catch {
    // 忽略存储不可用。
  }
}

function restoreImageBatch(): void {
  if (isEditing.value || route.query.resume !== 'batch') return

  try {
    const raw = sessionStorage.getItem(IMAGE_BATCH_STORAGE_KEY)
    if (!raw) return
    const results = JSON.parse(raw) as QuestionCreateResult[]
    if (!Array.isArray(results) || results.length === 0) return

    imageBatchResults.value = results
    batchSettled.value = false
    createStage.value = 'batch'
    void nextTick(() => {
      document.getElementById('batch-step-title')?.scrollIntoView({ block: 'start' })
    })
  } catch {
    clearStoredImageBatch()
  }
}

function handleBatchSettled(): void {
  batchSettled.value = true
  void loadHeroStats()
}

function handleBatchActive(): void {
  batchSettled.value = false
}

function openProducedQuestion(): void {
  const question = producedQuestion.value
  if (question) void router.push(`/questions/${question.id}`)
}

function openProducedPractice(): void {
  const question = producedQuestion.value
  if (question) void router.push(`/practice/${question.id}`)
}

function resetProduceEdits(): void {
  if (producedQuestion.value) initProduceFields(producedQuestion.value)
}

async function handleSubmit(): Promise<void> {
  if (submitting.value || !formRef.value) return

  attemptedSubmit.value = true
  validationSummary.value = []
  validationFields.value = []

  const validationErrors = await formRef.value.validate()
  if (validationErrors) {
    const fields = Object.keys(validationErrors)
    const messages: string[] = []

    validationFields.value = fields
    for (const field of fields) {
      const message = validationErrors[field]?.message
      if (message && !messages.includes(message)) messages.push(message)
    }
    validationSummary.value = messages

    // Keep the stem error visible when the user submits from preview mode.
    if (validationErrors.content_md) viewMode.value = 'edit'

    await nextTick()
    const firstField = FIELD_FOCUS_ORDER.find((field) => fields.includes(field)) ?? fields[0]
    if (firstField) focusField(firstField)
    else errorSummaryRef.value?.focus()
    return
  }

  if (structureError.value) {
    Message.error(structureError.value)
    await nextTick()
    const target = structureErrorRef.value
    if (target) {
      target.focus({ preventScroll: true })
      target.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
    return
  }

  submitting.value = true
  errorMessage.value = ''
  if (!isEditing.value) prepareDraftSubmit()

  try {
    const base = {
      subject: form.subject,
      content_md: form.content_md.trim(),
      answer_md: form.answer_md.trim() || null,
      explanation_md: form.explanation_md.trim() || null,
      tags: normalizedTags(),
    }

    if (isEditing.value) {
      const id = editingId.value
      if (id === null) throw new Error('错题编号不正确')

      const updated = await updateQuestion(id, {
        ...base,
        ...buildStructuralPayload(),
      })

      if (structureChanged() && !structureSaved(updated)) {
        throw new Error('保存后题型结构未同步，请重试；如持续失败请联系管理员。')
      }

      Message.success('修改已保存')
      editBaseline.value = formFingerprint()
      await router.push({
        path: `/questions/${updated.id}`,
        query: route.query.from === 'batch' ? { from: 'batch' } : {},
      })
    } else {
      const payload: QuestionCreate = {
        ...base,
        source_type: 'text',
        question_type: form.question_type,
      }

      if (form.question_type === 'choice') {
        payload.options = toChoiceOptions(form.options)
      } else if (form.question_type === 'blank') {
        payload.blanks = toBlankAnswers(form.blanks)
      }

      const result = await createQuestion(payload)
      await clearDraftAfterSubmit()

      Message.success({
        content: `已保存，AI 分析任务已入队（#${result.task_id}）`,
        duration: 3500,
      })
      await router.push(`/questions/${result.question.id}`)
    }
  } catch (cause) {
    if (!isEditing.value) cancelDraftSubmit()
    errorMessage.value = normalizeApiError(cause).message
  } finally {
    submitting.value = false
  }
}

async function handleRestoreDraft(): Promise<void> {
  viewMode.value = 'edit'
  restoreDraft()
  await nextTick()
  focusField('content_md')
}

async function handleRestoreLater(): Promise<void> {
  dismissDraftRestore()
  await nextTick()
  continueDraftButton.value?.focus()
}

async function handleShowDraft(): Promise<void> {
  showDraftRestore()
  await nextTick()
  restoreBarRef.value?.focusRestore()
}

async function handleDiscardDraft(): Promise<void> {
  await discardDraft()
  if (draftErrorMessage.value) Message.error(draftErrorMessage.value)
  else Message.success('草稿已丢弃')

  await nextTick()
  focusField('content_md')
}

async function handleResolveConflict(choice: 'local' | 'server'): Promise<void> {
  await resolveDraftConflict(choice)
  await nextTick()
  focusField('content_md')
}

watch(draftConflict, async (value) => {
  if (!value) return

  await nextTick()
  conflictPanelRef.value?.focus()
})

watch(
  form,
  () => {
    if (validationSummary.value.length === 0) return
    validationSummary.value = []
    validationFields.value = []
  },
  { deep: true },
)

function handleCancel(): void {
  if (isEditing.value && editingId.value !== null) {
    void router.push({
      path: `/questions/${editingId.value}`,
      query: route.query.from === 'batch' ? { from: 'batch' } : {},
    })
    return
  }
  void router.push('/questions')
}

function handleSaveShortcut(event: KeyboardEvent): void {
  if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return
  if (submitting.value || editLoading.value) return
  if (document.querySelector('.arco-modal-wrapper, [role="dialog"]')) return

  event.preventDefault()
  void handleSubmit()
}

function syncWideEditor(match: MediaQueryList | MediaQueryListEvent): void {
  isWideEditor.value = match.matches
  if (!match.matches && viewMode.value === 'split') viewMode.value = 'edit'
}

function handleInsertLatex(template: string, caretOffset: number): void {
  if (viewMode.value === 'preview') viewMode.value = 'edit'

  const textarea = document.getElementById('content-md') as HTMLTextAreaElement | null
  const start = textarea?.selectionStart ?? form.content_md.length
  const end = textarea?.selectionEnd ?? start
  const inserted = insertLatexTemplate(form.content_md, start, end, template, caretOffset)
  form.content_md = inserted.value

  void nextTick(() => {
    const next = document.getElementById('content-md') as HTMLTextAreaElement | null
    if (!next) return
    next.focus()
    next.setSelectionRange(inserted.caret, inserted.caret)
  })
}

const hasUnsavedEdit = computed(
  () => isEditing.value && editBaseline.value !== '' && formFingerprint() !== editBaseline.value,
)
const hasUnsavedCreate = computed(
  () =>
    !isEditing.value &&
    createStage.value === 'edit' &&
    intakeMode.value === 'text' &&
    hasDraftContent.value &&
    draftStatus.value !== 'saved',
)
const hasUnsavedWork = computed(
  () =>
    hasUnsavedEdit.value ||
    hasUnsavedCreate.value ||
    imageBatchDirty.value ||
    createStage.value === 'analyzing',
)

function handleBeforeUnload(event: BeforeUnloadEvent): void {
  if (!hasUnsavedWork.value) return
  event.preventDefault()
  event.returnValue = ''
}

onBeforeRouteLeave(() => {
  if (!hasUnsavedWork.value) return true
  return window.confirm('当前内容尚未保存，确定离开吗？')
})

onMounted(() => {
  if (isEditing.value) void loadEditingQuestion()
  else restoreImageBatch()
  void loadHeroStats()
  void loadSubjectDirectory()
  window.addEventListener('keydown', handleSaveShortcut)
  window.addEventListener('beforeunload', handleBeforeUnload)

  wideEditorQuery = window.matchMedia('(min-width: 1200px)')
  syncWideEditor(wideEditorQuery)
  wideEditorQuery.addEventListener('change', syncWideEditor)

  if (saveBarSentinel.value) {
    saveBarObserver = new IntersectionObserver(([entry]) => {
      showMobileSaveBar.value = !entry.isIntersecting
    })
    saveBarObserver.observe(saveBarSentinel.value)
  }
})

const createOrbStatus = computed<OrbStatus | null>(() => {
  if (analysisErrorText.value && !analysisDone.value) {
    return {
      mode: 'error',
      label: '分析失败',
      description: analysisErrorText.value,
      progress: 100,
    }
  }

  if (createStage.value === 'batch' && !batchSettled.value) {
    return {
      mode: 'thinking',
      label: 'AI 思考中',
      description: '正在逐题分析图片中的题目与知识点。',
      progress: null,
    }
  }

  if (createStage.value === 'analyzing' && !analysisDone.value) {
    return {
      mode: 'thinking',
      label: 'AI 思考中',
      description: '正在分析题干、知识点与错误原因。',
      progress: analysisPercent.value,
    }
  }

  if (
    similarPolling.value ||
    generatingSimilar.value ||
    (similarSubmitted.value && (generatedPreview.value?.length ?? 0) < 3)
  ) {
    const generated = generatedPreview.value?.length ?? 0
    return {
      mode: 'generating',
      label: '正在生成相似题',
      description: '三段并发生成中，完成后会自动展示。',
      progress: generated > 0 ? Math.round((generated / 3) * 100) : 15,
    }
  }

  if ((generatedPreview.value?.length ?? 0) >= 3) {
    return {
      mode: 'success',
      label: '相似题已生成',
      description: '3 道相似题已就绪，可以开始练习。',
      progress: 100,
    }
  }

  if (analysisDone.value) {
    return {
      mode: 'success',
      label: '分析完成',
      description: '答案与解析已写回题目，可以继续生成相似题。',
      progress: 100,
    }
  }

  if (createStage.value === 'batch' && batchSettled.value) {
    return {
      mode: 'success',
      label: '分析完成',
      description: '图片中的题目已完成分析。',
      progress: 100,
    }
  }

  return null
})

watchEffect(() => {
  setOrbStatus('create', createOrbStatus.value)
})

onBeforeUnmount(() => {
  stopAnalysisTimers()
  stopSimilarPolling()
  window.removeEventListener('keydown', handleSaveShortcut)
  window.removeEventListener('beforeunload', handleBeforeUnload)
  wideEditorQuery?.removeEventListener('change', syncWideEditor)
  wideEditorQuery = null
  saveBarObserver?.disconnect()
  saveBarObserver = null
  clearOrbStatus('create')
})
</script>

<template>
  <div class="page">
    <header class="create-hero" aria-labelledby="create-page-title">
      <div class="hero__stage">
        <div class="hero__art" aria-hidden="true">
          <HomeMascot :outline-scale="1.03" />
        </div>
      </div>

      <div class="create-hero__paper">
        <p class="hero__kicker">
          <span>录入概览</span>
          <span aria-hidden="true">·</span>
          <span>New Question</span>
        </p>
        <h1 id="create-page-title">{{ pageTitle }}</h1>

        <p class="hero__summary">
          <template v-if="createStage === 'batch'">
            <span
              ><b class="num">{{ imageBatchResults.length }}</b> 道题</span
            >
            <i class="hero__summary-sep" aria-hidden="true"></i>
            <span>{{ batchSettled ? '分析完成' : '逐题分析中' }}</span>
            <i class="hero__summary-sep" aria-hidden="true"></i>
            <span>图片录入</span>
          </template>
          <template v-else>
            <span v-if="displaySubject !== '待选学科'"
              ><b>{{ displaySubject }}</b> 学科</span
            >
            <span v-else>待选学科</span>
            <i class="hero__summary-sep" aria-hidden="true"></i>
            <span
              ><b>{{ displayTypeLabel }}</b></span
            >
            <i class="hero__summary-sep" aria-hidden="true"></i>
            <span
              ><b class="num">{{ displayChars }}</b> 字题干</span
            >
            <i class="hero__summary-sep" aria-hidden="true"></i>
            <span
              ><b class="num">{{ displayTags }}</b> 个标签</span
            >
          </template>
        </p>

        <p class="hero__subline">{{ pageDescription }}</p>

        <div class="hero__actions">
          <button
            v-if="isEditing"
            class="btn btn--primary create-save-top"
            type="button"
            :disabled="submitting || editLoading"
            :aria-busy="submitting"
            @click="handleSubmit"
          >
            <IconCheck aria-hidden="true" />
            {{ isEditing ? '保存修改' : '保存并分析' }}
          </button>
          <button class="btn btn--outline" type="button" @click="handleCancel">
            {{ isEditing ? '返回题目' : '返回错题本' }}
          </button>
        </div>

        <aside
          v-if="heroReady && heroWeek.length"
          class="hero__side hero__side--left"
          aria-label="近七天错题录入"
        >
          <p class="hero__side-label">近 7 天</p>
          <p class="hero__side-value">
            <b>{{ heroRecentCount }}</b
            ><span>道新录入</span>
          </p>
          <QuestionWeekBars :bars="heroWeek" :items="heroItems" />
          <p class="hero__side-note">最近录入 {{ heroUpdated }}</p>
          <div class="hero__side-rule" aria-hidden="true"></div>
        </aside>

        <aside
          v-if="heroReady && heroWeakest && heroSegments"
          class="hero__side hero__side--right"
          aria-label="薄弱学科"
        >
          <p class="hero__side-label">薄弱学科</p>
          <p class="hero__side-value">
            <b>{{ heroWeakest.title }}</b>
          </p>
          <p class="hero__side-rate">{{ heroWeakest.rate }}%<small>掌握率</small></p>
          <span class="hero__side-bar" aria-hidden="true">
            <i class="is-mastered" :style="{ width: heroSegments.mastered }"></i>
            <i class="is-reviewing" :style="{ width: heroSegments.reviewing }"></i>
            <i class="is-unmastered" :style="{ width: heroSegments.unmastered }"></i>
          </span>
          <p class="hero__side-note">
            {{ heroWeakest.count }} 道错题 · 待复习 {{ heroWeakest.due }}
          </p>
          <div class="hero__side-rule" aria-hidden="true"></div>
        </aside>
      </div>
    </header>

    <div v-if="!isEditing" class="create-divider" aria-hidden="true"></div>

    <div ref="saveBarSentinel" class="save-bar-sentinel" aria-hidden="true" />

    <LoadingSkeleton v-if="editLoading" variant="detail" label="正在加载错题" />
    <ErrorState
      v-else-if="editLoadError"
      title="错题加载失败"
      :message="editLoadError"
      :code="editLoadErrorCode"
      @retry="loadEditingQuestion"
    />

    <template v-else>
      <section
        v-if="!isEditing && createStage === 'edit' && intakeMode === null"
        class="intake-step"
        aria-labelledby="intake-step-title"
      >
        <div class="intake-step__head">
          <span class="intake-step__no" aria-hidden="true">01</span>
          <div>
            <h2 id="intake-step-title">选择录入方式</h2>
            <p class="intake-step__lede">
              把题目直接写下来，或者拍一张照片交给 AI 提取。两种方式之后都能回到这一步切换。
            </p>
          </div>
        </div>
        <IntakeChoiceStage v-model="intakeMode" :disabled="submitting" />
      </section>

      <section
        v-if="!isEditing && createStage === 'edit' && intakeMode === 'text'"
        class="stem-step"
        aria-labelledby="stem-step-title"
      >
        <div class="intake-step__head">
          <span class="intake-step__no" aria-hidden="true">02</span>
          <div>
            <h2 id="stem-step-title">题干</h2>
            <p class="intake-step__lede">
              直接书写，公式用 $...$
              包住。点上方符号插入，点正文里的公式会展开源码并高亮它影响的范围。
            </p>
          </div>
          <button class="stem-step__switch" type="button" @click="intakeMode = null">
            <span class="stem-step__switch-icon" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.4"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M15 6l-6 6 6 6" />
              </svg>
            </span>
            切换录入方式
          </button>
        </div>
        <MathEditor v-model="form.content_md" />

        <DraftRestoreBar
          v-if="draftCandidate && draftCandidateVisible && intakeMode === 'text'"
          ref="restoreBarRef"
          :updated-at="draftCandidate.updatedAt"
          :source="draftCandidate.source"
          @restore="handleRestoreDraft"
          @later="handleRestoreLater"
          @discard="handleDiscardDraft"
        />

        <section
          v-if="draftConflict && intakeMode === 'text'"
          ref="conflictPanelRef"
          class="draft-conflict"
          role="alert"
          tabindex="-1"
          aria-labelledby="draft-conflict-title"
        >
          <div class="draft-conflict__body">
            <p id="draft-conflict-title" class="draft-conflict__title">草稿版本冲突</p>
            <p class="draft-conflict__meta">
              服务端在 {{ draftConflictTime }} 有更新。当前输入仍保留在本地，请选择要保留的一份。
            </p>
          </div>
          <div class="draft-conflict__actions">
            <button
              class="btn btn--outline btn--sm"
              type="button"
              :disabled="resolvingConflict"
              :aria-busy="resolvingConflict"
              @click="handleResolveConflict('local')"
            >
              保留本地
            </button>
            <button
              class="btn btn--outline btn--sm"
              type="button"
              :disabled="resolvingConflict"
              :aria-busy="resolvingConflict"
              @click="handleResolveConflict('server')"
            >
              保留服务端
            </button>
          </div>
        </section>

        <div v-if="intakeMode === 'text'" class="draft-status">
          <span
            class="draft-status__dot"
            :class="`draft-status__dot--${draftStatusTone}`"
            aria-hidden="true"
          />
          <span
            class="draft-status__live"
            role="status"
            aria-live="polite"
            aria-atomic="true"
            :aria-busy="draftBusy"
          >
            {{ draftStatusText }}
            <span v-if="draftStatusHint" class="draft-status__hint">（{{ draftStatusHint }}）</span>
          </span>
          <div v-if="showDraftActions" class="draft-status__actions">
            <button
              v-if="showDraftRetry"
              class="btn btn--quiet btn--sm"
              type="button"
              :disabled="draftBusy"
              :aria-busy="draftBusy"
              @click="retryDraft"
            >
              重试同步
            </button>
            <button
              v-if="hasHiddenDraftCandidate"
              ref="continueDraftButton"
              class="btn btn--quiet btn--sm"
              type="button"
              @click="handleShowDraft"
            >
              继续草稿
            </button>
            <button
              v-if="hasDraftContent && !draftCandidateVisible"
              class="btn btn--quiet btn--sm"
              type="button"
              @click="handleDiscardDraft"
            >
              丢弃草稿
            </button>
          </div>
        </div>

        <div class="stem-submit">
          <p class="stem-submit__note">
            提交后 AI 判定题目信息并生成答案与解析；相似题在产出页按需生成。
          </p>
          <button
            class="btn btn--primary stem-submit__button"
            type="button"
            :disabled="submitting"
            :aria-busy="submitting"
            @click="submitTextAnalysis"
          >
            提交分析
          </button>
        </div>
        <p v-if="errorMessage" class="stem-submit__error" role="alert">{{ errorMessage }}</p>
      </section>

      <section
        v-if="!isEditing && createStage === 'edit' && intakeMode === 'image'"
        class="stem-step"
        aria-labelledby="image-step-title"
      >
        <div class="intake-step__head">
          <span class="intake-step__no" aria-hidden="true">02</span>
          <div>
            <h2 id="image-step-title">图片录入</h2>
            <p class="intake-step__lede">
              上传或拍摄题目图片，先裁剪出题目范围，再逐条核对 AI
              提取的题干；确认后和文本录入一样进入分析。
            </p>
          </div>
          <button class="stem-step__switch" type="button" @click="intakeMode = null">
            <span class="stem-step__switch-icon" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.4"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M15 6l-6 6 6 6" />
              </svg>
            </span>
            切换录入方式
          </button>
        </div>

        <ImageIntakeStage
          :active="true"
          @created="handleImageCreated"
          @update:dirty="imageBatchDirty = $event"
        />
      </section>

      <section
        v-if="!isEditing && createStage === 'batch' && imageBatchResults.length > 0"
        class="flow-step"
        aria-labelledby="batch-step-title"
      >
        <div class="intake-step__head">
          <span class="intake-step__no" aria-hidden="true">{{ batchSettled ? '04' : '03' }}</span>
          <div>
            <h2 id="batch-step-title">{{ batchSettled ? '分析产出' : 'AI 分析中' }}</h2>
            <p class="intake-step__lede">
              {{
                batchSettled
                  ? `本批 ${imageBatchResults.length} 道题已完成分析。每道题的答案与解析独立展示，勾选后可批量生成相似题。`
                  : `本批 ${imageBatchResults.length} 道题已分别保存并进入分析。每完成一道，就在这里展示该题的答案与解析。`
              }}
            </p>
          </div>
          <span class="flow-step__aside">本批 {{ imageBatchResults.length }} 道</span>
        </div>

        <ImageBatchOutput
          :results="imageBatchResults"
          @settled="handleBatchSettled"
          @active="handleBatchActive"
          @entry-again="continueEntryFlow"
        />
      </section>

      <section
        v-if="!isEditing && createStage === 'analyzing'"
        ref="analysisSectionRef"
        class="flow-step"
        aria-labelledby="analysis-step-title"
      >
        <div class="intake-step__head">
          <span class="intake-step__no" aria-hidden="true">03</span>
          <div>
            <h2 id="analysis-step-title">{{ analysisDone ? '分析完成' : 'AI 分析中' }}</h2>
            <p class="intake-step__lede">
              {{
                analysisDone
                  ? '答案与解析已生成，点「查看结果」展开题目信息与产出。'
                  : '题目已保存，分析在后台进行。你可以留在这里看进度，也可以先继续录入。'
              }}
            </p>
          </div>
        </div>

        <div class="analysis-card">
          <div class="analysis-card__side">
            <p class="analysis-card__state" :class="{ 'is-done': analysisDone }">
              <i aria-hidden="true"></i>{{ analysisDone ? 'DONE' : 'ANALYZING' }}
            </p>
            <p class="analysis-card__percent">{{ Math.round(analysisPercent) }}<small>%</small></p>
            <p class="analysis-card__elapsed">
              {{
                analysisDone ? `已完成 · 用时 ${analysisElapsed} 秒` : `已用 ${analysisElapsed} 秒`
              }}
            </p>
            <div class="analysis-card__actions">
              <template v-if="analysisDone">
                <button class="btn btn--primary" type="button" @click="showProducedResult">
                  查看结果
                </button>
                <button class="btn btn--outline" type="button" @click="continueEntryFlow">
                  继续录入
                </button>
              </template>
              <template v-else>
                <button class="btn btn--primary" type="button" @click="continueEntryFlow">
                  继续录入
                </button>
                <button class="btn btn--outline" type="button" @click="goTaskCenter">
                  去任务中心
                </button>
              </template>
            </div>
          </div>

          <div class="analysis-card__body">
            <div
              class="analysis-meter"
              role="progressbar"
              :aria-valuenow="Math.round(analysisPercent)"
              aria-valuemin="0"
              aria-valuemax="100"
            >
              <i :style="{ width: `${analysisPercent}%` }"></i>
            </div>
            <ol class="analysis-stages">
              <li
                v-for="stage in analysisStages"
                :key="stage.name"
                class="analysis-stage"
                :class="`is-${stage.state}`"
              >
                <span class="analysis-stage__dot" aria-hidden="true">
                  {{ stage.state === 'done' ? '✓' : '' }}
                </span>
                <span class="analysis-stage__name">{{ stage.name }}</span>
                <span class="analysis-stage__meta">
                  {{
                    stage.state === 'done' ? '完成' : stage.state === 'active' ? '进行中…' : '等待'
                  }}
                </span>
              </li>
            </ol>

            <div v-if="analysisErrorText" class="analysis-error" role="alert">
              <span><b>分析没有完成。</b>{{ analysisErrorText }}</span>
              <button class="btn btn--outline" type="button" @click="retryCreateAnalysis">
                重试分析
              </button>
            </div>

            <p v-else class="analysis-note" :class="{ 'is-done': analysisDone }">
              <template v-if="analysisDone">
                <b>分析完成。</b>
                结果已写回题目，点「查看结果」展开；也可以直接继续录入下一题。
              </template>
              <template v-else>
                <b>可以离开。</b>
                分析完成后结果会保存在任务中心；点「继续录入」回到第一步，也不会丢失这一题。
              </template>
            </p>

            <div v-if="analysisLog.length" class="analysis-log" aria-label="分析日志">
              <div v-for="line in analysisLog" :key="`${line.time}-${line.text}`">
                <span>{{ line.time }}</span> {{ line.text }}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section
        v-if="!isEditing && createStage === 'produced' && producedQuestion"
        ref="produceSectionRef"
        class="flow-step"
        aria-labelledby="produce-step-title"
      >
        <div class="intake-step__head">
          <span class="intake-step__no" aria-hidden="true">04</span>
          <div>
            <h2 id="produce-step-title">分析产出</h2>
            <p class="intake-step__lede">
              AI 已完成作答。学科、知识点、题型和答案解析都可以修改，改完保存即生效。
            </p>
          </div>
          <span class="produce-status"><i aria-hidden="true"></i>分析完成</span>
        </div>

        <article class="produce-card">
          <header class="produce-card__head">
            <h3>原始题面</h3>
            <span class="produce-badge">
              {{
                produceContent.trim() === producedQuestion.content_md.trim()
                  ? '保留录入原文'
                  : '题干已修改'
              }}
            </span>
            <span class="produce-card__meta">
              {{ producedQuestion.source_type === 'image' ? '图片录入' : '文本录入' }} ·
              {{ formatStatsTime(producedQuestion.created_at) }}
            </span>
          </header>
          <div class="produce-card__body">
            <div class="produce-original" :class="{ 'has-image': sourceImagePath }">
              <QuestionSourceImage
                v-if="sourceImagePath"
                :image-path="sourceImagePath"
                label="录入原图"
              />
              <div class="produce-stem">
                <MarkdownRenderer :content="produceContent" />
                <ol
                  v-if="produceType === 'choice' && produceOptionRows.length"
                  class="produce-options"
                >
                  <li v-for="row in produceOptionRows" :key="row.label">
                    <span class="produce-options__label">{{ row.label }}</span>
                    <MarkdownRenderer :content="row.content_md" compact />
                  </li>
                </ol>
              </div>
            </div>
          </div>
        </article>

        <article class="produce-card">
          <header class="produce-card__head">
            <h3>题目信息</h3>
            <span
              class="produce-badge"
              :class="{ 'produce-badge--pending': producedQuestion.subject === '待分析' }"
            >
              {{ producedQuestion.subject === '待分析' ? '待确认' : 'AI 分析' }}
            </span>
          </header>
          <div class="produce-info">
            <div class="produce-info__row">
              <span class="produce-info__label">学科</span>
              <div class="produce-info__value">
                <select v-model="produceSubject" class="produce-select" aria-label="学科">
                  <option v-for="subject in subjectOptions" :key="subject" :value="subject">
                    {{ subject }}
                  </option>
                </select>
                <span class="produce-hint">可修改</span>
              </div>
            </div>

            <div class="produce-info__row">
              <span class="produce-info__label">知识点</span>
              <div class="produce-info__value produce-tags">
                <span v-for="tag in produceTags" :key="tag" class="produce-tag">
                  {{ tag }}
                  <button type="button" :aria-label="`移除 ${tag}`" @click="removeProduceTag(tag)">
                    ×
                  </button>
                </span>
                <input
                  v-model="produceTagInput"
                  class="produce-tag-input"
                  placeholder="+ 添加"
                  aria-label="添加知识点"
                  @keydown.enter.prevent="addProduceTag"
                  @blur="addProduceTag"
                />
              </div>
            </div>

            <div class="produce-info__row">
              <span class="produce-info__label">题型</span>
              <div class="produce-info__value">
                <div class="produce-types" role="group" aria-label="题型">
                  <button
                    v-for="item in PRODUCE_TYPES"
                    :key="item.value"
                    type="button"
                    :class="{ 'is-active': produceType === item.value }"
                    :aria-pressed="produceType === item.value"
                    @click="setProduceType(item.value)"
                  >
                    {{ item.label }}
                  </button>
                </div>
                <span class="produce-hint">可修改</span>
              </div>
            </div>
          </div>

          <div v-if="produceType !== 'solve'" class="produce-structure">
            <ChoiceEditor
              v-if="produceType === 'choice'"
              v-model:options="produceOptions"
              v-model:correct-label="produceCorrectLabelModel"
              :show-validation="false"
            />
            <BlankEditor
              v-else
              v-model:content="produceContent"
              v-model:blanks="produceBlanks"
              :show-validation="false"
            />
          </div>
        </article>

        <article class="produce-card">
          <header class="produce-card__head">
            <h3>答案与解析</h3>
            <span class="produce-badge produce-badge--success">AI 生成</span>
            <button class="produce-edit" type="button" @click="produceEditing = !produceEditing">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M4 20h4L20 8l-4-4L4 16v4Z" />
                <path d="m13 7 4 4" />
              </svg>
              {{ produceEditing ? '预览' : '编辑' }}
            </button>
          </header>
          <div class="produce-card__body">
            <section class="produce-answer-block">
              <p class="produce-field-label">答案</p>
              <MathEditor
                v-if="produceEditing"
                v-model="produceAnswer"
                class="produce-editor"
                placeholder="写答案，公式用 $...$ 包住"
              />
              <div v-else-if="produceAnswer" class="produce-answer">
                <MarkdownRenderer :content="produceAnswer" />
              </div>
              <p v-else class="produce-empty">AI 还没有返回答案，可点「编辑」手动填写。</p>
            </section>

            <section class="produce-answer-block produce-answer-block--gap">
              <p class="produce-field-label">解析</p>
              <MathEditor
                v-if="produceEditing"
                v-model="produceExplanation"
                class="produce-editor"
                placeholder="写解析，公式用 $...$ 包住"
              />
              <div v-else-if="produceExplanation" class="produce-explain">
                <MarkdownRenderer :content="produceExplanation" />
              </div>
              <p v-else class="produce-empty">AI 还没有返回解析。</p>
            </section>
          </div>
        </article>

        <div v-if="produceDirty" class="produce-save">
          <span class="produce-save__state"><i aria-hidden="true"></i>有未保存的修改</span>
          <div class="produce-save__actions">
            <button class="btn btn--outline" type="button" @click="resetProduceEdits">
              放弃修改
            </button>
            <button
              class="btn btn--primary"
              type="button"
              :disabled="produceSaving"
              @click="saveProduceEdits"
            >
              {{ produceSaving ? '保存中…' : '保存修改' }}
            </button>
          </div>
        </div>

        <div class="produce-foot">
          <div class="produce-foot__info">
            <span class="produce-foot__label">相似题</span>
            <span v-if="generatedCount"
              >已生成 <b>{{ generatedCount }}</b> 道，可在错题本继续练习。</span
            >
            <span v-else-if="similarSubmitted">
              {{ similarPolling ? '已提交生成，正在等待结果…' : '已提交生成，可在任务中心查看。' }}
            </span>
            <span v-else>还没有生成。</span>
          </div>
          <div class="produce-foot__actions">
            <template v-if="generatedCount">
              <button class="btn btn--outline" type="button" @click="openProducedQuestion">
                查看相似题
              </button>
              <button class="btn btn--primary" type="button" @click="openProducedPractice">
                去练习
              </button>
            </template>
            <template v-else>
              <button
                class="btn btn--outline"
                type="button"
                :disabled="generatingSimilar || similarSubmitted"
                @click="generateSimilarQuestions"
              >
                {{ similarSubmitted ? '等待生成…' : '生成 3 道相似题' }}
              </button>
              <button class="btn btn--outline" type="button" @click="goTaskCenter">
                去任务中心
              </button>
            </template>
            <button class="btn btn--outline" type="button" @click="continueEntryFlow">
              继续录入
            </button>
          </div>
        </div>
      </section>

      <template v-if="isEditing">
        <a-alert
          v-if="errorMessage && intakeMode === 'text'"
          class="page__error"
          type="error"
          show-icon
          closable
          @close="errorMessage = ''"
        >
          {{ errorMessage }}
        </a-alert>

        <div v-show="intakeMode === 'text'" class="mode-panel">
          <div
            v-if="validationSummary.length > 0"
            id="create-error-summary"
            ref="errorSummaryRef"
            class="validation-summary"
            role="alert"
            tabindex="-1"
          >
            <p class="validation-summary__title">请先修正以下问题</p>
            <ul class="validation-summary__list">
              <li v-for="message in validationSummary" :key="message">{{ message }}</li>
            </ul>
          </div>

          <a-form
            ref="formRef"
            class="edit-form"
            :model="form"
            :rules="rules"
            layout="vertical"
            @submit="handleSubmit"
          >
            <div class="edit-flow">
              <section class="edit-section" aria-labelledby="edit-stem-heading">
                <div class="intake-step__head">
                  <span class="intake-step__no" aria-hidden="true">01</span>
                  <div>
                    <h2 id="edit-stem-heading">原始题面</h2>
                    <p class="intake-step__lede">改动会直接更新原题；可切换编辑、分栏与预览。</p>
                  </div>
                  <div class="seg edit-head-tools" role="group" aria-label="题干显示模式">
                    <button
                      type="button"
                      :aria-pressed="viewMode === 'edit'"
                      @click="viewMode = 'edit'"
                    >
                      编辑
                    </button>
                    <button
                      v-if="isWideEditor"
                      type="button"
                      :aria-pressed="viewMode === 'split'"
                      @click="viewMode = 'split'"
                    >
                      分栏
                    </button>
                    <button
                      type="button"
                      :aria-pressed="viewMode === 'preview'"
                      @click="viewMode = 'preview'"
                    >
                      预览
                    </button>
                  </div>
                </div>

                <article class="produce-card">
                  <header class="produce-card__head">
                    <h3>题干</h3>
                    <span class="produce-badge">必填</span>
                    <span class="produce-card__meta">
                      {{ editingQuestion?.source_type === 'image' ? '图片录入' : '文字录入' }} ·
                      {{ editingQuestion ? formatStatsTime(editingQuestion.created_at) : '' }}
                    </span>
                  </header>
                  <div class="produce-card__body">
                    <div class="stem-stage" :class="{ 'stem-stage--split': viewMode === 'split' }">
                      <div v-show="viewMode !== 'preview'" class="stem-editor">
                        <label class="field-label" for="content-md">题目原文</label>
                        <LatexToolbar @insert="handleInsertLatex" />
                        <a-form-item field="content_md" hide-label>
                          <a-textarea
                            v-model="form.content_md"
                            class="editor-area"
                            placeholder="例如：求函数 $f(x)=x^3-3x+1$ 的极值。"
                            :auto-size="{ minRows: 4, maxRows: 18 }"
                            :max-length="MAX_CONTENT_LENGTH"
                            :textarea-attrs="{
                              id: 'content-md',
                              'aria-required': 'true',
                              'aria-invalid': fieldHasError('content_md') ? 'true' : undefined,
                              'aria-describedby': fieldAria('content_md', 'content-md-help'),
                            }"
                            allow-clear
                          />
                        </a-form-item>
                        <div id="content-md-help" class="editor-meta">
                          <span>支持 Markdown；公式用 $...$ 或 $$...$$ 包裹</span>
                          <span class="editor-meta__count">
                            {{ form.content_md.length }} / {{ MAX_CONTENT_LENGTH }}
                          </span>
                        </div>
                      </div>

                      <div class="preview" :class="{ 'preview--solo': viewMode === 'preview' }">
                        <p class="preview__label">渲染预览</p>
                        <div class="preview__body">
                          <QuestionPreview
                            v-if="form.content_md.trim()"
                            :content="form.content_md"
                            :question-type="form.question_type"
                            :options="form.options"
                            :correct-label="choiceCorrectLabel"
                          />
                          <p v-else class="preview__empty">
                            {{
                              viewMode === 'preview'
                                ? '还没有内容，切换到编辑模式输入题干。'
                                : '输入题干后，这里会显示渲染结果。'
                            }}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </article>
              </section>

              <section class="edit-section" aria-labelledby="edit-meta-heading">
                <div class="intake-step__head">
                  <span class="intake-step__no" aria-hidden="true">02</span>
                  <div>
                    <h2 id="edit-meta-heading">题目信息</h2>
                    <p class="intake-step__lede">
                      学科、知识点与题型结构都可以改；保存后按新结构重新校验。
                    </p>
                  </div>
                </div>

                <article class="produce-card">
                  <header class="produce-card__head">
                    <h3>题目信息</h3>
                    <span class="produce-badge">可修改</span>
                  </header>

                  <div class="produce-info">
                    <div class="produce-info__row">
                      <span class="produce-info__label">
                        学科 <span class="produce-required">必填</span>
                      </span>
                      <div class="produce-info__value">
                        <a-form-item
                          field="subject"
                          hide-label
                          class="edit-inline-item edit-inline-item--subject"
                        >
                          <a-select
                            v-model="form.subject"
                            placeholder="请选择学科"
                            :options="editSubjectOptions"
                            allow-create
                            filterable
                            aria-label="学科"
                            aria-required="true"
                            :aria-invalid="fieldHasError('subject') ? 'true' : undefined"
                            :aria-describedby="fieldAria('subject')"
                          />
                        </a-form-item>
                      </div>
                    </div>

                    <div class="produce-info__row">
                      <span class="produce-info__label">知识点</span>
                      <div class="produce-info__value">
                        <a-form-item field="tags" hide-label class="edit-inline-item">
                          <a-input-tag
                            v-model="form.tags"
                            placeholder="输入后按回车添加"
                            :max-tag-count="MAX_TAGS"
                            :unique-value="true"
                            allow-clear
                            aria-label="知识点标签"
                            :aria-invalid="fieldHasError('tags') ? 'true' : undefined"
                            :aria-describedby="fieldAria('tags')"
                          />
                        </a-form-item>
                      </div>
                    </div>

                    <div class="produce-info__row">
                      <span class="produce-info__label">题型</span>
                      <div class="produce-info__value">
                        <div class="produce-types" role="group" aria-label="题型">
                          <button
                            v-for="item in PRODUCE_TYPES"
                            :key="item.value"
                            type="button"
                            :class="{ 'is-active': form.question_type === item.value }"
                            :aria-pressed="form.question_type === item.value"
                            @click="form.question_type = item.value"
                          >
                            {{ item.label }}
                          </button>
                        </div>
                        <span class="produce-hint">可修改</span>
                      </div>
                    </div>
                  </div>

                  <div v-if="form.question_type !== 'solve'" class="produce-structure">
                    <ChoiceEditor
                      v-if="form.question_type === 'choice'"
                      v-model:options="form.options"
                      v-model:correct-label="correctLabelModel"
                      :show-validation="attemptedSubmit"
                    />
                    <BlankEditor
                      v-else
                      v-model:content="form.content_md"
                      v-model:blanks="form.blanks"
                      :show-validation="attemptedSubmit"
                    />
                  </div>
                  <p v-else class="edit-solve-note">
                    解答题按完整题干保存，不需要额外选项或空位；小问可用 Markdown 编号表达。
                  </p>

                  <p
                    v-if="attemptedSubmit && structureError"
                    ref="structureErrorRef"
                    class="field-error structure-error"
                    role="alert"
                    tabindex="-1"
                  >
                    {{ structureError }}
                  </p>
                </article>
              </section>

              <section class="edit-section" aria-labelledby="edit-qa-heading">
                <div class="intake-step__head">
                  <span class="intake-step__no" aria-hidden="true">03</span>
                  <div>
                    <h2 id="edit-qa-heading">答案与解析</h2>
                    <p class="intake-step__lede">留空也可保存；已填写的内容不会被 AI 覆盖。</p>
                  </div>
                </div>

                <article class="produce-card">
                  <header class="produce-card__head">
                    <h3>答案与解析</h3>
                    <span class="produce-badge">可选</span>
                    <span class="produce-card__meta">留空时由 AI 补全</span>
                  </header>
                  <div class="produce-card__body">
                    <section class="produce-answer-block">
                      <p class="produce-field-label">答案</p>
                      <a-form-item field="answer_md" hide-label class="edit-editor-item">
                        <MathEditor
                          v-model="form.answer_md"
                          class="produce-editor"
                          placeholder="写答案，公式用 $...$ 包住"
                        />
                      </a-form-item>
                    </section>

                    <section class="produce-answer-block produce-answer-block--gap">
                      <p class="produce-field-label">解析</p>
                      <a-form-item field="explanation_md" hide-label class="edit-editor-item">
                        <MathEditor
                          v-model="form.explanation_md"
                          class="produce-editor"
                          placeholder="写解析，公式用 $...$ 包住"
                        />
                      </a-form-item>
                    </section>

                    <p class="hint">
                      已填写的内容不会被 AI 覆盖；留空时，分析任务会补全考点与解题摘要。
                    </p>
                  </div>
                </article>
              </section>
            </div>

            <div class="produce-foot edit-foot">
              <div class="produce-foot__info">
                <span class="produce-foot__label">保存后</span>
                <span>原题、答案、解析、题型结构与标签会立即更新；不会自动重新分析。</span>
              </div>
              <div class="produce-foot__actions">
                <button
                  class="btn btn--outline"
                  type="button"
                  :disabled="submitting"
                  @click="handleCancel"
                >
                  取消
                </button>
                <button
                  class="btn btn--primary"
                  type="button"
                  :disabled="submitting"
                  :aria-busy="submitting"
                  @click="handleSubmit"
                >
                  <IconCheck aria-hidden="true" />
                  保存修改
                </button>
              </div>
            </div>
          </a-form>

          <div
            class="sticky-actions"
            :class="{ 'sticky-actions--visible': showMobileSaveBar }"
            role="region"
            aria-label="录入操作"
          >
            <p>
              {{
                isEditing
                  ? '保存后会更新原题；如需重新分析，请在详情页发起。'
                  : '保存后将自动创建分析任务，可在任务中心查看进度。'
              }}
              · Ctrl / ⌘ + Enter 保存
            </p>
            <div class="sticky-actions__buttons">
              <button
                class="btn btn--outline"
                type="button"
                :disabled="submitting"
                @click="handleCancel"
              >
                取消
              </button>
              <button
                class="btn btn--primary"
                type="button"
                :disabled="submitting"
                :aria-busy="submitting"
                @click="handleSubmit"
              >
                <IconCheck aria-hidden="true" />
                {{ isEditing ? '保存修改' : '保存并分析' }}
              </button>
            </div>
          </div>
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
}

.create-hero {
  position: relative;
  margin-bottom: var(--space-5);
}

.hero__stage {
  position: relative;
  height: 300px;
}

.hero__art {
  --hero-cover: 172px;
  position: absolute;
  top: 14px;
  left: 50%;
  width: 340px;
  height: 340px;
  transform: translateX(-50%);
  -webkit-clip-path: inset(0 0 calc(100% - var(--hero-cover)) 0);
  clip-path: inset(0 0 calc(100% - var(--hero-cover)) 0);
  -webkit-mask-image: linear-gradient(
    to bottom,
    #000 0,
    #000 calc(var(--hero-cover) - 56px),
    transparent var(--hero-cover)
  );
  mask-image: linear-gradient(
    to bottom,
    #000 0,
    #000 calc(var(--hero-cover) - 56px),
    transparent var(--hero-cover)
  );
}

.hero__art :deep(.home-mascot__canvas) {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 340px;
  height: 340px;
  transform: translate(-50%, -50%);
}

.create-hero__paper {
  margin-top: -114px;
  padding: 30px 0 0;
  text-align: center;
}

.hero__kicker {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  margin: 0 0 4px;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.create-hero__paper h1 {
  margin: 0;
  font-size: 30px;
  line-height: 40px;
  font-weight: 650;
  letter-spacing: -0.012em;
}

.hero__summary {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: center;
  gap: 4px 10px;
  margin: 6px 0 0;
  color: var(--color-text-3);
  font-size: 13px;
  line-height: 20px;
}

.hero__summary b {
  color: var(--color-text-1);
  font-size: 14px;
  font-weight: 650;
}

.hero__summary .num {
  font-family: var(--font-mono);
}

.hero__summary-sep {
  width: 1px;
  height: 12px;
  transform: translateY(1px);
  background: var(--color-border-strong);
}

.hero__subline {
  max-width: 52em;
  margin: 6px auto 0;
  color: var(--color-text-2);
  font-size: 14px;
  line-height: 22px;
  text-wrap: pretty;
}

.hero__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 16px;
}

.hero__side {
  position: absolute;
  top: 34px;
  bottom: 24px;
  z-index: 2;
  display: flex;
  flex-direction: column;
  width: 240px;
  padding-top: 12px;
  padding-bottom: 34px;
  border-top: 1px solid var(--color-border-strong);
  pointer-events: none;
}

.hero__side--left {
  left: 0;
  align-items: flex-start;
  text-align: left;
}

.hero__side--right {
  right: 0;
  align-items: flex-end;
  text-align: right;
}

.hero__side-label {
  margin: 0;
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.hero__side-value {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin: 4px 0 0;
  color: var(--color-text-1);
  font-size: 12px;
  line-height: 1.2;
}

.hero__side-value b {
  font-family: var(--font-mono);
  font-size: 28px;
  font-weight: 650;
  letter-spacing: -0.03em;
}

.hero__side--right .hero__side-value b {
  font-family: var(--font-sans);
  font-size: 18px;
  font-weight: 650;
  letter-spacing: 0;
}

.hero__side-value span {
  color: var(--color-text-3);
  font-size: 12px;
}

.hero__side-note {
  margin: 8px 0 0;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.hero__side-rule {
  width: 100%;
  height: 1px;
  margin-top: auto;
  background: var(--color-border);
}

.hero__side-rate {
  display: flex;
  align-items: baseline;
  gap: 5px;
  margin: 2px 0 0;
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: 24px;
  font-weight: 650;
  line-height: 1.1;
}

.hero__side-rate small {
  color: var(--color-text-3);
  font-family: var(--font-sans);
  font-size: 12px;
  font-weight: 400;
}

.hero__side-bar {
  display: flex;
  width: 100%;
  height: 4px;
  margin-top: 8px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--color-page-deep);
}

.hero__side-bar i {
  display: block;
  height: 100%;
}

.hero__side-bar .is-mastered {
  background: #1f9d63;
}

.hero__side-bar .is-reviewing {
  background: #d99a1e;
}

.hero__side-bar .is-unmastered {
  background: #d64545;
}

.create-divider {
  margin-top: 6px;
  border-top: 1px solid var(--color-border);
}

.intake-step {
  margin-top: 18px;
  animation: calm-rise-in 0.32s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.intake-mini {
  display: flex;
  gap: 8px;
  margin-top: 14px;
}

.intake-mini__chip {
  height: 32px;
  padding: 0 14px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface);
  color: var(--color-text-3);
  font-size: 13px;
  cursor: pointer;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease,
    color 0.15s ease,
    transform 0.12s ease;
}

.intake-mini__chip:active {
  transform: scale(0.96);
}

.intake-mini__chip:hover {
  border-color: var(--color-border-strong);
  color: var(--color-text-1);
}

.intake-mini__chip.is-active {
  border-color: var(--color-primary-border);
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
  font-weight: 600;
}

.stem-step {
  margin-top: 18px;
  animation: calm-rise-in 0.32s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.stem-step .intake-step__head {
  margin: 0 0 12px;
}

.stem-step__switch {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
}

.stem-step__switch-icon {
  display: grid;
  flex: none;
  width: 18px;
  height: 18px;
  place-items: center;
  border-radius: 50%;
  background: var(--color-primary);
  color: #fff;
  transition: background-color 0.12s ease;
}

.stem-step__switch-icon svg {
  width: 11px;
  height: 11px;
}

.stem-step__switch:hover {
  color: var(--color-primary);
}

.stem-step__switch:hover .stem-step__switch-icon {
  background: var(--color-primary-hover);
}

.stem-submit {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 14px 0 0;
}

.stem-submit__note {
  margin: 0;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 19px;
}

.stem-submit__button {
  margin-left: auto;
}

.stem-submit__error {
  margin: 8px 0 0;
  color: var(--color-danger-text);
  font-size: 13px;
}

.flow-step {
  margin: 18px 0 0;
  animation: calm-rise-in 0.32s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.flow-step .intake-step__head {
  margin-bottom: 14px;
}

.flow-step__aside {
  margin-left: auto;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 30px;
  white-space: nowrap;
}

.analysis-card {
  display: grid;
  grid-template-columns: 208px minmax(0, 1fr);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  overflow: hidden;
}

.analysis-card__side {
  padding: 18px;
  border-right: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
}

.analysis-card__state {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.1em;
}

.analysis-card__state i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-primary);
  box-shadow: 0 0 0 4px var(--color-primary-soft);
}

.analysis-card__state.is-done {
  color: var(--color-success-text);
}

.analysis-card__state.is-done i {
  background: var(--color-success-text);
  box-shadow: 0 0 0 4px var(--color-success-soft);
}

.analysis-card__percent {
  margin: 14px 0 0;
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: 34px;
  line-height: 40px;
  font-weight: 650;
  letter-spacing: -0.03em;
}

.analysis-card__percent small {
  color: var(--color-text-3);
  font-family: var(--font-sans);
  font-size: 12px;
  font-weight: 400;
  letter-spacing: 0;
}

.analysis-card__elapsed {
  margin: 2px 0 0;
  color: var(--color-text-3);
  font-size: 12px;
}

.analysis-card__actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 18px;
}

.analysis-card__body {
  padding: 18px 20px;
}

.analysis-meter {
  height: 6px;
  border-radius: 999px;
  background: var(--color-border);
  overflow: hidden;
}

.analysis-meter i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--color-primary) 0%, #4f87ff 100%);
  transition: width 0.4s ease;
}

.analysis-stages {
  margin: 16px 0 0;
  padding: 0;
  list-style: none;
}

.analysis-stage {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr) auto;
  gap: 4px 10px;
  align-items: baseline;
  padding: 9px 0;
  border-top: 1px dashed var(--color-border);
}

.analysis-stage:first-child {
  border-top: 0;
}

.analysis-stage__dot {
  display: grid;
  place-items: center;
  align-self: center;
  width: 14px;
  height: 14px;
  border: 1px solid var(--color-border-strong);
  border-radius: 50%;
  color: transparent;
  font-size: 9px;
  line-height: 1;
}

.analysis-stage__name {
  color: var(--color-text-2);
  font-size: 13px;
}

.analysis-stage__meta {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
}

.analysis-stage.is-done .analysis-stage__dot {
  border-color: var(--color-success-border);
  background: var(--color-success-soft);
  color: var(--color-success-text);
}

.analysis-stage.is-done .analysis-stage__name {
  color: var(--color-text-1);
}

.analysis-stage.is-active .analysis-stage__dot {
  border-color: var(--color-primary);
  background: var(--color-primary);
  box-shadow: 0 0 0 4px var(--color-primary-soft);
  animation: calm-soft-pulse 1.4s ease-in-out infinite;
}

.analysis-stage.is-active .analysis-stage__name {
  color: var(--color-text-1);
  font-weight: 600;
}

.analysis-stage.is-active .analysis-stage__meta {
  color: var(--color-primary);
}

.analysis-note {
  margin: 14px 0 0;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 19px;
}

.analysis-note b {
  margin-right: 4px;
  color: var(--color-text-1);
  font-weight: 600;
}

.analysis-note.is-done {
  border-color: var(--color-success-border);
  background: var(--color-success-soft);
}

.analysis-error {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 14px;
  padding: 10px 12px;
  border: 1px solid var(--color-danger-border);
  border-radius: var(--radius-md);
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  font-size: 12px;
  line-height: 19px;
}

.analysis-error b {
  margin-right: 4px;
  font-weight: 600;
}

.analysis-error .btn {
  margin-left: auto;
  flex: none;
}

.analysis-log {
  margin: 14px 0 0;
  padding: 12px 14px;
  border-left: 2px solid var(--color-primary-border);
  background: var(--color-primary-softer);
  color: var(--color-text-2);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 20px;
}

.analysis-log span {
  color: var(--color-text-3);
}

.produce-card {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  overflow: hidden;
  animation: calm-rise-in 0.3s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.produce-card:nth-of-type(2) {
  animation-delay: 50ms;
}

.produce-card:nth-of-type(3) {
  animation-delay: 100ms;
}

.produce-card + .produce-card {
  margin-top: 12px;
}

.produce-card__head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 20px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
}

.produce-card__head h3 {
  margin: 0;
  color: var(--color-text-1);
  font-size: 13px;
  font-weight: 650;
  letter-spacing: 0.01em;
}

.produce-card__meta {
  margin-left: auto;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 20px;
  letter-spacing: 0.04em;
  white-space: nowrap;
}

.produce-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  color: var(--color-success-text);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 30px;
  white-space: nowrap;
}

.produce-status i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-success-text);
  box-shadow: 0 0 0 3px var(--color-success-soft);
}

.produce-badge {
  padding: 0 8px;
  border: 1px solid var(--color-primary-border);
  border-radius: 999px;
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 20px;
  letter-spacing: 0.04em;
}

.produce-badge--success {
  border-color: var(--color-success-border);
  background: var(--color-success-soft);
  color: var(--color-success-text);
}

.produce-badge--pending {
  border-color: var(--color-warning-border);
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

.produce-edit {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  margin-left: auto;
  padding: 0 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
  color: var(--color-text-2);
  font-size: 12px;
  cursor: pointer;
  transition:
    border-color 0.12s ease,
    color 0.12s ease;
}

.produce-edit svg {
  width: 12px;
  height: 12px;
}

.produce-edit:hover {
  border-color: var(--color-primary-border);
  color: var(--color-primary);
}

.produce-card__body {
  padding: 18px 20px;
  color: var(--color-text-1);
  font-size: 14px;
  line-height: 24px;
}

.produce-original {
  display: grid;
  gap: 14px;
}

.produce-original.has-image {
  grid-template-columns: 220px minmax(0, 1fr);
  align-items: start;
}

.produce-stem {
  padding: 16px 18px;
  border-left: 2px solid var(--color-primary);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  background: var(--color-surface-subtle);
  font-size: 15px;
  line-height: 26px;
}

.produce-stem :deep(.katex-display) {
  margin: 6px 0;
}

.produce-options {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 12px 0 0;
  padding: 10px 0 0;
  border-top: 1px dashed var(--color-border);
  list-style: none;
}

.produce-options li {
  display: flex;
  gap: 8px;
  align-items: baseline;
}

.produce-options__label {
  flex: none;
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 24px;
}

.produce-structure {
  padding: 14px 20px 18px;
  border-top: 1px solid var(--color-border);
}

.produce-answer-block + .produce-answer-block {
  margin-top: 18px;
  padding-top: 16px;
  border-top: 1px solid var(--color-border);
}

.produce-answer {
  padding: 12px 16px;
  border-left: 2px solid var(--color-primary);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  background: var(--color-primary-softer);
  font-size: 15px;
  line-height: 25px;
}

.produce-answer :deep(p:last-child) {
  margin-bottom: 0;
}

.produce-explain {
  max-width: 92ch;
  color: var(--color-text-1);
  font-size: 14px;
  line-height: 26px;
}

.produce-info {
  padding: 0;
}

.produce-info__row {
  display: grid;
  grid-template-columns: 88px minmax(0, 1fr);
  gap: 16px;
  align-items: center;
  padding: 13px 20px;
}

.produce-info__row + .produce-info__row {
  border-top: 1px solid var(--color-border);
}

.produce-info__label {
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 30px;
}

.produce-info__value {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.produce-select {
  height: 30px;
  padding: 0 28px 0 10px;
  border: 1px solid var(--color-primary-border);
  border-radius: var(--radius-sm);
  background: var(--color-primary-softer)
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%235f6775' stroke-width='1.4' stroke-linecap='round'/%3E%3C/svg%3E")
    no-repeat right 10px center;
  color: var(--color-text-1);
  font-size: 13px;
  appearance: none;
  cursor: pointer;
}

.produce-select:hover {
  border-color: var(--color-primary);
}

.produce-select:focus-visible {
  outline: 2px solid var(--color-primary-soft);
  border-color: var(--color-primary);
}

.produce-hint {
  color: var(--color-text-3);
  font-size: 11px;
}

.produce-tags {
  gap: 6px;
}

.produce-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 8px;
  border: 1px solid var(--color-primary-border);
  border-radius: var(--radius-sm);
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
  font-size: 12px;
  line-height: 22px;
}

.produce-tag button {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
  opacity: 0.7;
}

.produce-tag button:hover {
  opacity: 1;
}

.produce-tag-input {
  width: 84px;
  height: 24px;
  padding: 0 8px;
  border: 1px dashed var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-2);
  font-size: 12px;
  transition: border-color 0.12s ease;
}

.produce-tag-input::placeholder {
  color: var(--color-text-3);
}

.produce-tag-input:hover {
  border-color: var(--color-primary-border);
}

.produce-tag-input:focus {
  border-color: var(--color-primary);
  outline: none;
}

.produce-types {
  display: inline-flex;
  padding: 2px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface-subtle);
}

.produce-types button {
  height: 24px;
  padding: 0 12px;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--color-text-3);
  font-size: 12px;
  cursor: pointer;
  transition:
    background-color 0.12s ease,
    color 0.12s ease;
}

.produce-types button:hover {
  color: var(--color-text-1);
}

.produce-types button.is-active {
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
  font-weight: 600;
}

.produce-field-label {
  margin: 0 0 8px;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.produce-editor :deep(.math-editor__card) {
  border-color: var(--color-border-strong);
  border-radius: var(--radius-sm);
}

.produce-editor :deep(.math-editor__surface) {
  min-height: 180px;
}

.produce-editor :deep(.math-editor__body) {
  min-height: 180px;
}

.produce-empty {
  margin: 0;
  color: var(--color-text-3);
  font-size: 13px;
}

.produce-save {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 14px;
  padding: 10px 14px;
  border: 1px solid var(--color-primary-border);
  border-left: 2px solid var(--color-primary);
  border-radius: var(--radius-sm);
  background: var(--color-primary-softer);
  color: var(--color-text-2);
  font-size: 12px;
  animation: calm-pop-in 0.22s ease both;
}

.produce-save__state {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--color-primary-active);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.04em;
}

.produce-save__state i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-primary);
  animation: calm-soft-pulse 1.6s ease-in-out infinite;
}

.produce-save__actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.produce-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 14px;
  padding: 14px 16px;
  border: 1px dashed var(--color-border-strong);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
  color: var(--color-text-2);
  font-size: 12px;
}

.produce-foot__info {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.produce-foot__label {
  flex: none;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.08em;
  white-space: nowrap;
}

.produce-foot__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.produce-foot b {
  color: var(--color-text-1);
}

.intake-step__head {
  position: relative;
  display: flex;
  gap: 14px;
  align-items: flex-start;
  padding-left: 12px;
}

.intake-step__head::before {
  content: '';
  position: absolute;
  top: 2px;
  left: 0;
  width: 3px;
  height: 26px;
  border-radius: 2px;
  background: var(--color-primary);
}

.intake-step__no {
  flex: none;
  margin-top: 0;
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  line-height: 30px;
  letter-spacing: 0.08em;
}

.intake-step__head h2 {
  margin: 0;
  font-size: 22px;
  line-height: 30px;
  font-weight: 650;
  letter-spacing: -0.01em;
}

.intake-step__lede {
  max-width: 62ch;
  margin: 4px 0 0;
  color: var(--color-text-3);
  font-size: 13px;
  line-height: 20px;
  text-wrap: pretty;
}

@media (max-width: 1023px) {
  .hero__side {
    display: none;
  }
}

@media (max-width: 767px) {
  .hero__stage {
    height: 250px;
  }

  .hero__art {
    --hero-cover: 140px;
    top: 8px;
    width: 280px;
    height: 280px;
  }

  .hero__art :deep(.home-mascot__canvas) {
    width: 280px;
    height: 280px;
  }

  .create-hero__paper {
    margin-top: -90px;
    padding: 20px 16px 18px;
  }

  .create-hero__paper h1 {
    font-size: 24px;
    line-height: 32px;
  }

  .analysis-card {
    grid-template-columns: 1fr;
  }

  .produce-original.has-image {
    grid-template-columns: 1fr;
  }

  .analysis-card__side {
    border-right: 0;
    border-bottom: 1px solid var(--color-border);
  }

  .stem-submit {
    flex-wrap: wrap;
  }

  .stem-submit__button {
    margin-left: 0;
  }
}

.page__error {
  align-items: flex-start;
  margin-bottom: var(--space-5);
}

.draft-status {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px var(--space-2);
  margin-bottom: var(--space-4);
  padding: 7px var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
  color: var(--color-text-2);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.draft-status__dot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 50%;
  background: var(--color-text-3);
}

.draft-status__dot--live {
  background: var(--color-primary);
}

.draft-status__dot--success {
  background: var(--color-success);
}

.draft-status__dot--warning {
  background: var(--color-warning);
}

.draft-status__dot--danger {
  background: var(--color-danger);
}

.draft-status__live {
  font-weight: 500;
  color: var(--color-text-2);
}

.draft-status__hint {
  min-width: 0;
  color: var(--color-text-3);
  font-weight: 400;
  overflow-wrap: anywhere;
}

.draft-status__actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-1);
  margin-left: auto;
}

.draft-conflict {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: var(--space-4);
  padding: 11px var(--space-4);
  border: 1px solid var(--color-warning-border);
  border-radius: var(--radius-lg);
  background: var(--color-warning-soft);
}

.draft-conflict__body {
  min-width: 0;
}

.draft-conflict__title {
  color: var(--color-text-1);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  font-weight: 650;
}

.draft-conflict__meta {
  color: var(--color-text-2);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  overflow-wrap: anywhere;
}

.draft-conflict__actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.validation-summary {
  margin-bottom: var(--space-4);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-danger-border);
  border-radius: var(--radius-md);
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.validation-summary__title {
  font-weight: 650;
}

.validation-summary__list {
  margin-top: var(--space-1);
  padding-left: 1.2em;
  list-style: disc;
}

@media (max-width: 767px) {
  .draft-status__actions {
    width: 100%;
    margin-left: 0;
  }

  .draft-conflict {
    align-items: stretch;
    flex-direction: column;
  }
}

.mode-panel {
  display: block;
}

.editor-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  align-items: start;
  gap: var(--space-5);
}

.editor-main,
.editor-side {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  min-width: 0;
}

.editor-side {
  position: sticky;
  top: calc(var(--layout-topbar-height) + var(--space-5));
}

/* Segmented edit / preview control */
.seg {
  display: inline-flex;
  margin-left: auto;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
  overflow: hidden;
}

.seg button {
  min-height: 32px;
  padding: 0 11px;
  border: 0;
  background: var(--color-surface);
  color: var(--color-text-2);
  font-size: var(--text-sm);
  line-height: 1;
}

.seg button + button {
  border-left: 1px solid var(--color-border);
}

.seg button:hover {
  background: var(--color-bg);
}

.seg button[aria-pressed='true'] {
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
  font-weight: 650;
}

/* Stem editor */
.editor-area.editor-area :deep(.arco-textarea) {
  min-height: 138px;
  padding: 13px var(--space-4);
  background: var(--color-surface);
  font-size: var(--text-base);
  line-height: var(--text-base-leading);
  resize: vertical;
}

.panel__body.panel__body :deep(.arco-form-item) {
  margin-bottom: 0;
}

.editor-meta {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
  margin-top: 7px;
  color: var(--color-text-3);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.editor-meta__count {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.stem-stage {
  min-width: 0;
}

.stem-stage--split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  align-items: start;
  gap: var(--space-4);
}

.stem-stage--split .preview {
  margin-top: 0;
  padding-top: 0;
  border-top: 0;
}

.stem-stage--split .preview__body {
  max-width: none;
}

.preview {
  margin-top: var(--space-4);
  padding-top: 13px;
  border-top: 1px dashed var(--color-border-strong);
}

.preview--solo {
  margin-top: 0;
  padding-top: 0;
  border-top: 0;
}

.preview__label {
  color: var(--color-text-3);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  font-weight: 600;
  letter-spacing: 0.06em;
}

.preview__body {
  max-width: 46em;
  margin-top: var(--space-1);
}

.preview__empty {
  color: var(--color-text-3);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

/* Answer + structure */
.field + .field {
  margin-top: var(--space-3);
}

.panel__head .tag {
  flex: none;
}

.structure-hint {
  margin-top: var(--space-3);
}

.structure-error {
  margin-top: var(--space-3);
}

.info-note {
  margin-top: var(--space-4);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
  color: var(--color-text-2);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  text-wrap: pretty;
}

/* Side metadata */
.meta-panel.meta-panel :deep(.arco-form-item) {
  margin-bottom: 0;
}

.meta-panel :deep(.arco-form-item-message) {
  margin-top: var(--space-1);
}

.meta-panel :deep(.arco-input-tag) {
  gap: 6px;
  padding: 4px 7px;
}

.save-steps {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin: 0;
  list-style: none;
}

.save-steps li {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  color: var(--color-text-2);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.save-steps__num {
  display: grid;
  place-items: center;
  flex: none;
  width: 24px;
  height: 24px;
  border: 1px solid var(--color-border-strong);
  border-radius: 50%;
  background: var(--color-surface);
  color: var(--color-primary-active);
  font-family: var(--font-math);
  font-size: var(--text-sm);
  line-height: 1;
}

/* Save actions: inline on desktop, fixed above the mobile tab bar. */
.save-bar-sentinel {
  height: 0;
}

.sticky-actions {
  display: none;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-top: var(--space-5);
  padding: 11px var(--space-4);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  box-shadow: none;
}

.sticky-actions > p {
  color: var(--color-text-3);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.sticky-actions__buttons {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

/* Edit mode: same produce-card grammar as the generated result page. */
.edit-form {
  display: block;
}

.edit-flow {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

.edit-section {
  min-width: 0;
}

.edit-head-tools {
  margin-left: auto;
  align-self: center;
}

.edit-inline-item {
  flex: 1 1 220px;
  min-width: 0;
  margin-bottom: 0;
}

.edit-inline-item--subject {
  flex: 0 1 240px;
}

.produce-required {
  color: var(--color-danger-text);
  font-size: 11px;
  line-height: 18px;
  font-weight: 500;
}

.edit-inline-item :deep(.arco-form-item-content) {
  min-width: 0;
}

.edit-inline-item :deep(.arco-select),
.edit-inline-item :deep(.arco-input-tag) {
  width: 100%;
}

.edit-editor-item {
  margin-bottom: 0;
}

.edit-editor-item :deep(.arco-form-item-content) {
  min-width: 0;
}

.edit-section .produce-editor :deep(.math-editor__surface),
.edit-section .produce-editor :deep(.math-editor__body) {
  min-height: 120px;
}

@media (max-width: 767px) {
  .edit-section .produce-editor :deep(.math-editor__surface),
  .edit-section .produce-editor :deep(.math-editor__body) {
    min-height: 96px;
  }
}

.edit-solve-note {
  padding: 14px 20px 18px;
  border-top: 1px solid var(--color-border);
  color: var(--color-text-3);
  font-size: 13px;
  line-height: 21px;
  text-wrap: pretty;
}

.edit-foot {
  margin-top: var(--space-5);
}

@media (max-width: 900px) {
  .edit-section .intake-step__head {
    flex-wrap: wrap;
  }

  .edit-head-tools {
    width: 100%;
    margin-left: 0;
  }
}

@media (max-width: 767px) {
  .edit-flow {
    gap: var(--space-5);
  }

  .edit-section .intake-step__head {
    display: grid;
    grid-template-columns: 18px minmax(0, 1fr);
    column-gap: 10px;
    row-gap: 8px;
  }

  .edit-head-tools {
    grid-column: 1 / -1;
    margin-top: 2px;
    margin-left: 0;
  }

  .edit-head-tools button {
    flex: 1;
  }

  .edit-inline-item,
  .edit-inline-item--subject {
    flex-basis: 100%;
  }

  .edit-section .produce-info__row {
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
    padding: 11px 14px;
  }

  .edit-section .produce-info__label {
    line-height: 20px;
  }

  .edit-solve-note {
    padding: 12px 14px 14px;
  }

  .edit-foot {
    align-items: stretch;
    flex-direction: column;
  }

  .edit-foot .produce-foot__actions {
    display: none;
  }
}

@media (max-width: 1100px) {
  .editor-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .editor-side {
    position: static;
  }
}

@media (max-width: 767px) {
  .panel__head {
    padding: 12px var(--space-4);
  }

  .panel__body,
  .panel--pad {
    padding: var(--space-4);
  }

  .editor-layout {
    display: flex;
    flex-direction: column;
  }

  .editor-side {
    order: -1;
  }

  .save-info-card {
    display: none;
  }

  .editor-meta {
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
  }

  .mode-panel {
    padding-bottom: 96px;
  }

  .sticky-actions {
    display: flex;
    position: fixed;
    right: 32px;
    bottom: calc(var(--layout-bottom-nav-height) + env(safe-area-inset-bottom) + var(--space-2));
    left: 32px;
    z-index: 35;
    margin: 0;
    flex-direction: column;
    align-items: stretch;
    padding: 10px var(--space-3);
    box-shadow: var(--shadow-bar);
    visibility: hidden;
    transform: translateY(calc(100% + 24px));
    transition:
      transform 0.2s ease,
      visibility 0.2s ease;
  }

  .sticky-actions--visible {
    visibility: visible;
    transform: translateY(0);
  }

  .sticky-actions > p {
    display: none;
  }

  .sticky-actions__buttons {
    width: 100%;
  }

  .sticky-actions__buttons .btn {
    flex: 1;
    min-height: 44px;
  }
}
</style>
