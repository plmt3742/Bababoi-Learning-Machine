<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Message, Modal } from '@arco-design/web-vue'
import {
  IconArrowLeft,
  IconArrowRight,
  IconCheck,
  IconDelete,
  IconDown,
  IconEdit,
  IconRefresh,
} from '@arco-design/web-vue/es/icon'
import '@arco-design/web-vue/es/message/style/css.js'
import EmptyState from '../components/common/EmptyState.vue'
import ErrorState from '../components/common/ErrorState.vue'
import LoadingSkeleton from '../components/common/LoadingSkeleton.vue'
import MarkdownRenderer from '../components/common/MarkdownRenderer.vue'
import QuestionSourceImage from '../components/question/QuestionSourceImage.vue'
import HomeMascot from '../components/home/HomeMascot.vue'
import { clearOrbStatus, setOrbStatus, type OrbStatus } from '../composables/useOrbStatus'
import {
  buildQuestionTrailCrumbs,
  clearNavTrail,
  setNavTrail,
} from '../composables/useNavTrail'
import StatusChip from '../components/common/StatusChip.vue'
import GenerationProgress from '../components/ai/GenerationProgress.vue'
import GenerationSegments from '../components/ai/GenerationSegments.vue'
import AnalysisCard from '../components/question/AnalysisCard.vue'
import GeneratedQuestionCard from '../components/question/GeneratedQuestionCard.vue'
import {
  analyzeQuestion,
  generateQuestions,
  getQuestion,
  removeQuestion,
  updateQuestion,
} from '../api/questions'
import { cancelTask, retryTask } from '../api/tasks'
import { listSubjects } from '../api/subjects'
import { normalizeApiError } from '../api/errors'
import type {
  GeneratedQuestion,
  GenerationTargetIndex,
  QuestionDetail,
  SubjectSummary,
  Task,
} from '../api/types'
import { useTaskPolling } from '../composables/useTaskPolling'
import { hasActiveTasks, latestTask } from '../utils/task'
import { isSegmentTask, summarizeSegments } from '../utils/segments'
import {
  difficultyLabel,
  formatDate,
  formatDateTime,
  masteryStatusLabel,
  questionTypeLabel,
  validationStatusLabel,
} from '../utils/question'
import { statusChipSpec } from '../utils/statusChip'

const route = useRoute()
const router = useRouter()

const question = ref<QuestionDetail | null>(null)
const loading = ref(true)
const errorMessage = ref('')
const errorCode = ref('')
const notFound = ref(false)

const deleteDialogVisible = ref(false)
const deleteError = ref('')
const deleting = ref(false)
const submittingGeneration = ref(false)
const refreshing = ref(false)
const generationRequested = ref(false)
const generationMode = ref<'legacy' | 'segments'>('legacy')
const actionError = ref('')
const retryingTaskId = ref<number | null>(null)
const cancelingTaskId = ref<number | null>(null)
const reanalyzing = ref(false)
const refreshQueued = ref(false)
const subjects = ref<SubjectSummary[]>([])
const selectedSubject = ref('')
const movingSubject = ref(false)
const subjectMoveError = ref('')

const handledDoneTaskIds = new Set<number>()
let knownQuizTaskId = 0
let loadToken = 0

const questionId = computed<number | null>(() => {
  const raw = route.params.id
  const value = Array.isArray(raw) ? raw[0] : raw
  if (!value) return null

  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) && parsed > 0 && String(parsed) === value ? parsed : null
})

const {
  tasks: liveTasks,
  polling: isPolling,
  loading: tasksLoading,
  timedOut: pollingTimedOut,
  stopped: pollingStopped,
  error: pollingError,
  start: startTaskPolling,
  stop: stopTaskPolling,
  refresh: refreshTasks,
  reset: resetTaskPolling,
  setTasks: setPollingTasks,
} = useTaskPolling({
  questionId: () => questionId.value,
  intervalMs: 1500,
  timeoutMs: 120_000,
})

const createdAt = computed(() => (question.value ? formatDateTime(question.value.created_at) : ''))
const detailTitle = computed(() => question.value?.subject.trim() || '错题详情')
const difficultyText = computed(() =>
  question.value?.analysis ? difficultyLabel(question.value.analysis.difficulty) : '待分析',
)
const hasSourceImage = computed(
  () => question.value?.source_type === 'image' && Boolean(question.value?.image_path),
)
const fromBatch = computed(() => route.query.from === 'batch')
const analysisChip = computed(() => {
  if (analysisReady.value) return { label: '分析完成', tone: 'success', mark: 'check' } as const
  if (analysisFailed.value) return { label: '分析失败', tone: 'danger', mark: 'cross' } as const
  if (analysisCanceled.value) return { label: '已取消', tone: 'muted', mark: 'ring' } as const
  if (analysisPending.value)
    return { label: '分析中', tone: 'primary', mark: 'dot', pulse: true } as const
  return { label: '待分析', tone: 'neutral', mark: 'ring' } as const
})
const hasAnswer = computed(() => Boolean(question.value?.answer_md?.trim()))
const hasExplanation = computed(() => Boolean(question.value?.explanation_md?.trim()))
const blanks = computed(() => question.value?.blanks ?? [])
const hasAnswerContent = computed(() => hasAnswer.value || blanks.value.length > 0)
const hasAnyQa = computed(() => hasAnswerContent.value || hasExplanation.value)
const sortedGeneratedQuestions = computed(() => {
  const items = question.value?.generated_questions ?? []
  const hasTargetIndex = items.some(
    (item) => item.target_index !== null && item.target_index !== undefined,
  )
  if (!hasTargetIndex) return items

  return [...items].sort((left, right) => (left.target_index ?? 99) - (right.target_index ?? 99))
})
const generatedCount = computed(() => sortedGeneratedQuestions.value.length)
const generatedDetailVisible = ref(false)
const activeGenerated = ref<GeneratedQuestion | null>(null)
const activeGeneratedIndex = ref(1)
const activeGeneratedBlanks = computed(() => activeGenerated.value?.blanks ?? [])
const activeGeneratedHasQa = computed(
  () =>
    Boolean(activeGenerated.value?.answer_md?.trim()) ||
    activeGeneratedBlanks.value.length > 0 ||
    Boolean(activeGenerated.value?.explanation_md?.trim()),
)
const activeGeneratedPracticeText = computed(() => {
  const item = activeGenerated.value
  if (!item || item.practice_count === undefined) return ''
  const correct = item.correct_count ?? 0
  const last = item.last_practiced_at ? ` · 最近 ${formatDate(item.last_practiced_at)}` : ''
  return `练习 ${item.practice_count} 次 · 答对 ${correct} 次${last}`
})
const activeGeneratedValidationClass = computed(() => {
  if (activeGenerated.value?.validation_status === 'valid') return 'tag--ok'
  if (activeGenerated.value?.validation_status === 'invalid') return 'tag--fail'
  return 'tag--draft'
})

function openGeneratedDetail(item: GeneratedQuestion, index: number): void {
  activeGenerated.value = item
  activeGeneratedIndex.value = index
  generatedDetailVisible.value = true
}
const analysisReady = computed(() => Boolean(question.value?.analysis))
const subjectChoices = computed(() => {
  const current = question.value?.subject ?? ''
  const names = subjects.value.filter((subject) => subject.name !== '待分析').map((s) => s.name)
  return [...new Set([current, ...names, '待分类'].filter(Boolean))]
})

async function loadSubjects(): Promise<void> {
  try {
    subjects.value = (await listSubjects()).items
  } catch {
    subjects.value = []
  }
}

async function moveToSubject(): Promise<void> {
  const current = question.value
  const next = selectedSubject.value
  if (!current || !next || next === current.subject || movingSubject.value) return
  movingSubject.value = true
  subjectMoveError.value = ''
  try {
    const updated = await updateQuestion(current.id, { subject: next })
    question.value = { ...current, subject: updated.subject }
    Message.success(next === '待分类' ? '已移到「待分类」' : `已归入《${next}》`)
    void loadSubjects()
  } catch (cause) {
    selectedSubject.value = current.subject
    subjectMoveError.value = normalizeApiError(cause).message
  } finally {
    movingSubject.value = false
  }
}

const analysisTask = computed(() => latestTask(liveTasks.value, 'analysis'))
const legacyTasks = computed(() => liveTasks.value.filter((task) => !isSegmentTask(task)))
const legacyQuizTask = computed(() => latestTask(legacyTasks.value, 'quiz'))
const segmentSummary = computed(() => summarizeSegments(liveTasks.value))
const segmentActive = computed(() => segmentSummary.value.activeCount > 0)

const analysisPending = computed(
  () =>
    !analysisReady.value &&
    (analysisTask.value?.status === 'queued' || analysisTask.value?.status === 'running'),
)
const analysisFailed = computed(
  () => !analysisReady.value && analysisTask.value?.status === 'failed',
)
const analysisCanceled = computed(
  () => !analysisReady.value && analysisTask.value?.status === 'canceled',
)
const quizActive = computed(() => {
  if (generationMode.value === 'segments') return segmentActive.value
  return legacyQuizTask.value?.status === 'queued' || legacyQuizTask.value?.status === 'running'
})
const generationBusy = computed(() => quizActive.value || generationRequested.value)

const generationComplete = computed(() => {
  if (!analysisReady.value || generatedCount.value < 3) return false
  if (hasActiveTasks(liveTasks.value)) return false
  if (generationMode.value === 'segments') return segmentSummary.value.failedCount === 0
  return legacyQuizTask.value?.status !== 'failed'
})

const detailOrbStatus = computed<OrbStatus | null>(() => {
  if (analysisFailed.value) {
    return {
      mode: 'error',
      label: '分析失败',
      description: '分析任务未成功完成，可重试或返回编辑原题。',
      progress: 100,
    }
  }

  if (analysisCanceled.value) {
    return {
      mode: 'error',
      label: '分析已取消',
      description: '可在 AI 分析中重新发起，或先补全题目信息。',
      progress: 100,
    }
  }

  if (analysisPending.value) {
    return {
      mode: 'thinking',
      label: 'AI 思考中',
      description: '正在分析这道错题的知识点与错误原因。',
      progress: null,
    }
  }

  if (generationBusy.value) {
    return {
      mode: 'generating',
      label: '正在生成相似题',
      description: '三段并发生成中，完成后会自动展示。',
      progress: Math.max(10, Math.round((generatedCount.value / 3) * 100)),
    }
  }

  if (generationMode.value === 'segments' && segmentSummary.value.failedCount > 0) {
    return {
      mode: 'error',
      label: '部分相似题生成失败',
      description: '可在右侧处理进度中单独重试失败段。',
      progress: 100,
    }
  }

  if (generationComplete.value) {
    return {
      mode: 'success',
      label: '相似题已生成',
      description: `${generatedCount.value} 道相似题已就绪，可以开始练习。`,
      progress: 100,
    }
  }

  if (analysisReady.value) {
    return {
      mode: 'success',
      label: '分析完成',
      description: '考点、错误原因与解析已写回这道题。',
      progress: 100,
    }
  }

  return null
})

watchEffect(() => {
  setOrbStatus('detail', detailOrbStatus.value)
})

const generatedEmptyHint = computed(() => {
  if (generationBusy.value) return '相似题正在生成，完成后会自动出现在这里。'
  if (generationMode.value === 'segments' && segmentSummary.value.failedCount > 0) {
    return '部分相似题生成失败，可在右侧处理进度中单独重试失败段。'
  }
  if (
    generationMode.value === 'segments' &&
    (segmentSummary.value.status === 'canceled' ||
      segmentSummary.value.status === 'partial-canceled')
  ) {
    return '有生成段已取消，可在右侧「处理进度」中重新生成该段。'
  }
  if (analysisPending.value) return 'AI 分析完成后，即可在右侧生成 3 道相似题。'
  if (analysisFailed.value) return '分析任务未成功完成，处理后可生成相似题。'
  if (analysisCanceled.value) return '分析任务已取消，可在「AI 分析」中点击「重新分析」。'
  if (!analysisReady.value) return 'AI 分析完成后，即可在右侧生成 3 道相似题。'
  return '在「处理进度」中点击「生成相似题」，完成后会在本页展示 3 道题。'
})

function rememberLatestQuizTask(tasks: Task[]): void {
  const latestQuizTask = latestTask(tasks, 'quiz')
  if (latestQuizTask && latestQuizTask.id > knownQuizTaskId) {
    knownQuizTaskId = latestQuizTask.id
  }
}

async function loadQuestion(): Promise<void> {
  const id = questionId.value

  resetTaskPolling()
  handledDoneTaskIds.clear()
  knownQuizTaskId = 0
  generationRequested.value = false
  generationMode.value = 'legacy'
  retryingTaskId.value = null
  refreshQueued.value = false

  if (id === null) {
    loading.value = false
    notFound.value = true
    errorMessage.value = ''
    question.value = null
    clearNavTrail()
    return
  }

  const token = ++loadToken
  loading.value = true
  notFound.value = false
  errorMessage.value = ''
  errorCode.value = ''
  actionError.value = ''

  try {
    const detail = await getQuestion(id, { includeGenerated: true })
    if (token !== loadToken) return

    question.value = detail
    selectedSubject.value = detail.subject
    void loadSubjects()
    generationMode.value = detail.tasks.some(isSegmentTask) ? 'segments' : 'legacy'
    setPollingTasks(detail.tasks)
    rememberLatestQuizTask(detail.tasks)
    for (const task of detail.tasks) {
      if (task.status === 'done') handledDoneTaskIds.add(task.id)
    }

    if (hasActiveTasks(detail.tasks)) startTaskPolling()
  } catch (cause) {
    if (token !== loadToken) return

    const apiError = normalizeApiError(cause)
    if (apiError.status === 404) {
      notFound.value = true
      question.value = null
    } else {
      errorMessage.value = apiError.message
      errorCode.value = apiError.code
      question.value = null
    }
    clearNavTrail()
  } finally {
    if (token === loadToken) loading.value = false
  }
}

async function refreshQuestion(options: { silent?: boolean } = {}): Promise<void> {
  const current = question.value
  if (!current) return
  if (refreshing.value) {
    refreshQueued.value = true
    return
  }

  const token = loadToken
  refreshing.value = true
  if (!options.silent) actionError.value = ''

  try {
    const detail = await getQuestion(current.id, { includeGenerated: true })
    if (token !== loadToken) return

    question.value = detail
    if (detail.tasks.some(isSegmentTask)) generationMode.value = 'segments'
    generationRequested.value = false
    rememberLatestQuizTask(detail.tasks)

    for (const task of detail.tasks) {
      if (task.status === 'done') handledDoneTaskIds.add(task.id)
    }
  } catch (cause) {
    if (token === loadToken) actionError.value = normalizeApiError(cause).message
  } finally {
    refreshing.value = false
    if (token !== loadToken) {
      refreshQueued.value = false
    } else if (refreshQueued.value) {
      refreshQueued.value = false
      void refreshQuestion({ silent: true })
    }
  }
}

function confirmOverwriteGenerated(): Promise<boolean> {
  return new Promise((resolve) => {
    Modal.confirm({
      title: '覆盖已有相似题？',
      content: '重新生成会替换现有 3 道相似题，旧题的练习记录会保留。',
      okText: '重新生成',
      cancelText: '取消',
      onOk: () => resolve(true),
      onCancel: () => resolve(false),
    })
  })
}

async function handleGenerate(): Promise<void> {
  const current = question.value
  if (!current || submittingGeneration.value || generationBusy.value) return

  submittingGeneration.value = true
  actionError.value = ''

  try {
    const overwrite = generatedCount.value >= 3
    if (overwrite && !(await confirmOverwriteGenerated())) return
    const result = await generateQuestions(current.id, overwrite ? { force: true } : undefined)
    if (result.reused) {
      Message.info('已生成过 3 道相似题，本次未重复调用 AI')
      return
    }
    const hasSegmentTargets = result.tasks.some((task) => task.target_index !== null)

    generationMode.value = hasSegmentTargets ? 'segments' : 'legacy'
    generationRequested.value = true
    if (hasSegmentTargets) current.generated_questions = []
    startTaskPolling()

    const legacyTask = result.tasks[0]
    Message.success({
      content: hasSegmentTargets
        ? `已提交 ${result.tasks.length} 个并发生成任务，完成后会自动展示相似题。`
        : `已提交生成任务（#${legacyTask.task_id}），完成后会自动展示相似题。`,
      duration: 4000,
    })
  } catch (cause) {
    actionError.value = normalizeApiError(cause).message
  } finally {
    submittingGeneration.value = false
  }
}

async function handleRetryTask(taskId: number): Promise<void> {
  if (retryingTaskId.value !== null) return

  retryingTaskId.value = taskId
  actionError.value = ''

  try {
    await retryTask(taskId)
    Message.success('已重新提交任务')
    startTaskPolling()
  } catch (cause) {
    actionError.value = normalizeApiError(cause).message
  } finally {
    retryingTaskId.value = null
  }
}

async function handleReanalyze(): Promise<void> {
  const current = question.value
  if (!current || reanalyzing.value) return

  reanalyzing.value = true
  actionError.value = ''

  try {
    await analyzeQuestion(current.id)
    Message.success('已重新提交分析任务')
    startTaskPolling()
  } catch (cause) {
    actionError.value = normalizeApiError(cause).message
  } finally {
    reanalyzing.value = false
  }
}

async function handleCancelTask(taskId: number): Promise<void> {
  if (cancelingTaskId.value !== null) return

  cancelingTaskId.value = taskId
  actionError.value = ''

  try {
    await cancelTask(taskId)
    Message.success('任务已取消')
    await refreshTasks()
  } catch (cause) {
    actionError.value = normalizeApiError(cause).message
  } finally {
    cancelingTaskId.value = null
  }
}

async function handleRegenerateSegment(index: GenerationTargetIndex): Promise<void> {
  const current = question.value
  if (!current) return

  actionError.value = ''

  try {
    await generateQuestions(current.id, { target_index: index })
    Message.success('已重新提交该段生成')
    startTaskPolling()
  } catch (cause) {
    actionError.value = normalizeApiError(cause).message
  }
}

async function handleRefreshTasks(): Promise<void> {
  const result = await refreshTasks()
  if (result === null) return

  if (!hasActiveTasks(result)) {
    await refreshQuestion({ silent: true })
  }
}

function handleRefreshQuestion(): void {
  void refreshQuestion()
}

async function handleDelete(): Promise<boolean> {
  const current = question.value
  if (!current || deleting.value) return false

  deleting.value = true
  deleteError.value = ''

  try {
    await removeQuestion(current.id)
    Message.success('错题已删除')
    deleteDialogVisible.value = false
    await router.replace('/questions')
    return true
  } catch (cause) {
    deleteError.value = normalizeApiError(cause).message
    return false
  } finally {
    deleting.value = false
  }
}

function openDeleteDialog(): void {
  deleteError.value = ''
  deleteDialogVisible.value = true
}

function goPractice(): void {
  if (!question.value) return
  void router.push(`/practice/${question.value.id}`)
}

function goEdit(): void {
  if (!question.value) return
  void router.push({
    path: `/questions/${question.value.id}/edit`,
    query: fromBatch.value ? { from: 'batch' } : {},
  })
}

function goBack(): void {
  if (fromBatch.value) {
    void router.push({ path: '/questions/new', query: { resume: 'batch' } })
    return
  }
  void router.push('/questions')
}

watch(
  () => liveTasks.value,
  (next) => {
    let shouldRefreshQuestion = false

    for (const task of next) {
      if (task.status !== 'done' || handledDoneTaskIds.has(task.id)) continue

      handledDoneTaskIds.add(task.id)
      shouldRefreshQuestion = true
    }

    const latestQuizTask = latestTask(next, 'quiz')
    if (latestQuizTask && latestQuizTask.id > knownQuizTaskId) {
      knownQuizTaskId = latestQuizTask.id
      generationRequested.value = false
    }

    if (shouldRefreshQuestion) void refreshQuestion({ silent: true })
  },
)

watch(questionId, () => void loadQuestion(), { immediate: true })
watch(question, (value) => {
  selectedSubject.value = value?.subject ?? ''
  if (value) setNavTrail(buildQuestionTrailCrumbs(value, { currentQuestion: true }))
})

onBeforeUnmount(() => {
  loadToken += 1
  clearOrbStatus('detail')
})
</script>

<template>
  <div class="page">
    <LoadingSkeleton v-if="loading" variant="detail" label="正在加载错题详情" />

    <EmptyState
      v-else-if="notFound"
      title="错题不存在或已删除"
      description="这道错题可能已被删除，或链接中的编号不正确。"
      action-label="返回错题本"
      @action="router.push('/questions')"
    />

    <ErrorState
      v-else-if="errorMessage"
      title="错题详情加载失败"
      :message="errorMessage"
      :code="errorCode"
      @retry="loadQuestion"
    />

    <template v-else-if="question">
      <article class="record">
        <header class="record__head">
          <div class="record__top">
            <a class="backlink" href="/questions" @click.prevent="goBack">
              <IconArrowLeft class="icon" />
              {{ fromBatch ? '返回分析产出' : '返回错题本' }}
            </a>
            <div class="record__actions">
              <StatusChip
                :label="masteryStatusLabel(question.mastery_status)"
                v-bind="statusChipSpec(question.mastery_status)"
              />
              <button class="btn btn--outline btn--sm" type="button" @click="goEdit">
                <IconEdit class="icon" />
                编辑
              </button>
              <button class="btn btn--danger btn--sm" type="button" @click="openDeleteDialog">
                <IconDelete class="icon" />
                删除
              </button>
            </div>
          </div>

          <div class="record__identity">
            <p class="record__kicker">
              <span>错题档案</span>
              <span class="record__kicker-sep" aria-hidden="true">·</span>
              <span class="record__kicker-en">Question Record</span>
            </p>
            <h1>{{ detailTitle }}</h1>
            <p class="record__meta">
              <span
                ><b>{{ questionTypeLabel(question.question_type) }}</b></span
              >
              <i class="record__sep" aria-hidden="true"></i>
              <span v-if="question.analysis"
                ><b>{{ difficultyText }}</b> 难度</span
              >
              <span v-else>难度待分析</span>
              <i class="record__sep" aria-hidden="true"></i>
              <span
                ><b>{{ generatedCount }}</b> 道相似题</span
              >
            </p>
            <p class="record__stamp">录入 {{ createdAt }}</p>
          </div>

          <div class="record__art" aria-hidden="true">
            <div class="record__art-inner">
              <HomeMascot />
            </div>
          </div>
        </header>

        <div class="record__grid">
          <div class="record__main">
            <section class="band" aria-labelledby="original-title">
              <header class="band__head">
                <span class="band__no" aria-hidden="true">01</span>
                <h2 id="original-title">原题</h2>
                <span class="band__meta">
                  {{ questionTypeLabel(question.question_type) }} ·
                  {{ question.source_type === 'image' ? '图片录入' : '文字录入' }}
                </span>
              </header>

              <div class="stem-layout" :class="{ 'stem-layout--image': hasSourceImage }">
                <div class="stem">
                  <MarkdownRenderer :content="question.content_md" />
                </div>
                <QuestionSourceImage
                  v-if="hasSourceImage"
                  :image-path="question.image_path ?? ''"
                  label="录入原图"
                  class="stem__image"
                />
              </div>

              <ol v-if="question.options?.length" class="options">
                <li v-for="option in question.options" :key="option.label" class="options__item">
                  <span class="options__label">{{ option.label }}</span>
                  <MarkdownRenderer :content="option.content_md" compact />
                </li>
              </ol>

              <div v-if="hasAnyQa" class="qa-strip">
                <div v-if="hasAnswerContent" class="qa-row qa-row--answer">
                  <span class="qa-row__label">答案<span aria-hidden="true">Answer</span></span>
                  <div class="qa-row__body">
                    <MarkdownRenderer v-if="hasAnswer" :content="question.answer_md ?? ''" />
                    <ul v-if="blanks.length" class="qa-blanks">
                      <li v-for="blank in blanks" :key="blank.index" class="qa-blank">
                        <span class="qa-blank__label">第 {{ blank.index }} 空</span>
                        <MarkdownRenderer :content="blank.answer_md" compact />
                      </li>
                    </ul>
                  </div>
                </div>

                <div v-if="hasExplanation" class="qa-row">
                  <span class="qa-row__label">解析<span aria-hidden="true">Solution</span></span>
                  <div class="qa-row__body">
                    <MarkdownRenderer :content="question.explanation_md ?? ''" />
                  </div>
                </div>
              </div>

              <p v-else class="band__empty">暂无答案与解析，AI 分析任务完成后会自动补全。</p>
            </section>

            <section class="band" aria-labelledby="analysis-title">
              <header class="band__head">
                <span class="band__no" aria-hidden="true">02</span>
                <h2 id="analysis-title">AI 分析</h2>
                <StatusChip class="band__chip" v-bind="analysisChip" />
              </header>

              <AnalysisCard
                :analysis="question.analysis"
                :pending="analysisPending"
                :failed="analysisFailed"
                :canceled="analysisCanceled"
                :reanalyzing="reanalyzing"
                @reanalyze="handleReanalyze"
              />
            </section>
          </div>

          <aside class="record__margin" aria-label="错题处理">
            <section v-if="generationComplete" class="margin-block" aria-label="处理进度">
              <div class="margin-head">
                <h2>处理进度</h2>
                <span class="margin-head__en" aria-hidden="true">Progress</span>
                <StatusChip class="margin-head__chip" label="已完成" tone="success" mark="check" />
              </div>
              <ol class="margin-flow">
                <li class="margin-flow__item">
                  <span class="margin-flow__mark" aria-hidden="true">
                    <IconCheck class="icon" />
                  </span>
                  <div class="margin-flow__body">
                    <span class="margin-flow__title">AI 分析</span>
                    <span class="margin-flow__meta">考点与错误原因已提取</span>
                  </div>
                  <span class="margin-flow__state">已完成</span>
                </li>
                <li class="margin-flow__item">
                  <span class="margin-flow__mark" aria-hidden="true">
                    <IconCheck class="icon" />
                  </span>
                  <div class="margin-flow__body">
                    <span class="margin-flow__title">相似题</span>
                    <span class="margin-flow__meta">全部生成，可以去练习</span>
                  </div>
                  <span class="margin-flow__state">{{ generatedCount }} / 3 道</span>
                </li>
              </ol>
              <button
                class="btn btn--primary btn--block margin-cta"
                type="button"
                @click="goPractice"
              >
                去练习 · {{ generatedCount }} 道相似题
                <IconArrowRight class="icon" />
              </button>
            </section>

            <section v-else class="margin-block">
              <GenerationSegments
                v-if="generationMode === 'segments'"
                :tasks="liveTasks"
                :polling="isPolling"
                :loading="tasksLoading"
                :timed-out="pollingTimedOut"
                :stopped="pollingStopped"
                :error-message="pollingError?.message ?? ''"
                :error-code="pollingError?.code ?? ''"
                :generated-count="generatedCount"
                :analysis-ready="analysisReady"
                :generation-requested="generationRequested"
                :retrying-task-id="retryingTaskId"
                :canceling-task-id="cancelingTaskId"
                :reanalyzing="reanalyzing"
                @retry="handleRetryTask"
                @cancel="handleCancelTask"
                @regenerate="handleRegenerateSegment"
                @reanalyze="handleReanalyze"
                @stop="stopTaskPolling"
                @refresh="handleRefreshTasks"
                @generate="handleGenerate"
                @practice="goPractice"
              />
              <GenerationProgress
                v-else
                :tasks="legacyTasks"
                :polling="isPolling"
                :loading="tasksLoading"
                :timed-out="pollingTimedOut"
                :stopped="pollingStopped"
                :error-message="pollingError?.message ?? ''"
                :error-code="pollingError?.code ?? ''"
                :generated-count="generatedCount"
                :analysis-ready="analysisReady"
                :generation-requested="generationRequested"
                :retrying-task-id="retryingTaskId"
                :reanalyzing="reanalyzing"
                @retry="handleRetryTask"
                @reanalyze="handleReanalyze"
                @stop="stopTaskPolling"
                @refresh="handleRefreshTasks"
                @generate="handleGenerate"
                @practice="goPractice"
              />
            </section>

            <section class="margin-block margin-block--book" aria-labelledby="book-picker-title">
              <div class="margin-head">
                <h2 id="book-picker-title">所属错题本</h2>
                <span class="margin-head__en" aria-hidden="true">Book</span>
                <span v-if="question.subject === '待分类'" class="margin-warn">待分类</span>
              </div>
              <span class="margin-select-wrap">
                <select
                  v-model="selectedSubject"
                  class="margin-select"
                  :disabled="movingSubject"
                  aria-label="选择所属错题本"
                  @change="moveToSubject"
                >
                  <option v-for="name in subjectChoices" :key="name" :value="name">
                    {{ name }}
                  </option>
                </select>
                <IconDown class="margin-select__icon" aria-hidden="true" />
              </span>
              <p class="margin-hint">
                {{
                  question.subject === '待分类'
                    ? '这道题还没归入学科，选一个学科就会进入对应错题本。'
                    : '换一个书目，这道题会跟着移动。'
                }}
              </p>
              <p v-if="subjectMoveError" class="margin-error">{{ subjectMoveError }}</p>
              <RouterLink
                class="margin-link"
                :to="{ path: '/questions', query: { subject: question.subject } }"
              >
                查看这本错题本
                <span aria-hidden="true">→</span>
              </RouterLink>
            </section>

            <p v-if="actionError" class="margin-error" role="alert">{{ actionError }}</p>
          </aside>
        </div>

        <section class="record__similar" aria-labelledby="generated-title">
          <header class="band__head">
            <span class="band__no" aria-hidden="true">03</span>
            <h2 id="generated-title">相似题</h2>
            <span class="band__meta">共 {{ generatedCount }} 道</span>
            <button
              class="btn btn--quiet btn--sm band__refresh"
              type="button"
              :disabled="refreshing"
              @click="handleRefreshQuestion"
            >
              <IconRefresh class="icon" />
              {{ refreshing ? '刷新中…' : '刷新' }}
            </button>
          </header>

          <div v-if="generatedCount > 0" class="trio">
            <GeneratedQuestionCard
              v-for="(item, index) in sortedGeneratedQuestions"
              :key="item.id"
              :question="item"
              :index="item.target_index ?? index + 1"
              :style="{ '--gen-index': index }"
              @open="openGeneratedDetail(item, item.target_index ?? index + 1)"
            />
          </div>

          <div v-else class="empty-note">
            <p class="empty-note__title">还没有生成题</p>
            <p class="empty-note__text">{{ generatedEmptyHint }}</p>
          </div>
        </section>
      </article>
    </template>

    <a-modal
      v-model:visible="generatedDetailVisible"
      align-center
      title="相似题详情"
      width="min(760px, calc(100vw - 32px))"
      :footer="false"
      @cancel="activeGenerated = null"
    >
      <div v-if="activeGenerated" class="gen-detail">
        <div class="gen-detail__head">
          <p class="gen-detail__kicker">
            <span class="gen-detail__no">{{ String(activeGeneratedIndex).padStart(2, '0') }}</span>
            第 {{ activeGeneratedIndex }} 道
          </p>
          <div class="gen-detail__tags">
            <span class="tag">{{ questionTypeLabel(activeGenerated.question_type) }}</span>
            <span class="tag tag--point">{{ difficultyLabel(activeGenerated.difficulty) }}</span>
            <span class="tag" :class="activeGeneratedValidationClass">
              {{ validationStatusLabel(activeGenerated.validation_status) }}
            </span>
          </div>
        </div>

        <div class="stem gen-detail__stem">
          <MarkdownRenderer :content="activeGenerated.content_md" />
        </div>

        <ol v-if="activeGenerated.options?.length" class="options gen-detail__options">
          <li v-for="option in activeGenerated.options" :key="option.label" class="options__item">
            <span class="options__label">{{ option.label }}</span>
            <MarkdownRenderer :content="option.content_md" compact />
          </li>
        </ol>

        <div v-if="activeGeneratedHasQa" class="qa-strip gen-detail__qa">
          <div v-if="activeGenerated.answer_md?.trim()" class="qa-row qa-row--answer">
            <span class="qa-row__label">答案<span>Answer</span></span>
            <div class="qa-row__body">
              <MarkdownRenderer :content="activeGenerated.answer_md" />
            </div>
          </div>

          <div v-if="activeGeneratedBlanks.length" class="qa-row">
            <span class="qa-row__label">填空<span>Blank</span></span>
            <div class="qa-row__body">
              <ul class="qa-blanks">
                <li v-for="blank in activeGeneratedBlanks" :key="blank.index" class="qa-blank">
                  <span class="qa-blank__label">第 {{ blank.index }} 空</span>
                  <MarkdownRenderer :content="blank.answer_md" compact />
                </li>
              </ul>
            </div>
          </div>

          <div v-if="activeGenerated.explanation_md?.trim()" class="qa-row">
            <span class="qa-row__label">解析<span>Solution</span></span>
            <div class="qa-row__body">
              <MarkdownRenderer :content="activeGenerated.explanation_md" />
            </div>
          </div>
        </div>

        <p v-else class="gen-detail__empty">暂无答案与解析。</p>
        <p v-if="activeGeneratedPracticeText" class="gen-detail__practice">
          {{ activeGeneratedPracticeText }}
        </p>
      </div>
    </a-modal>

    <a-modal
      v-model:visible="deleteDialogVisible"
      title="删除这道错题？"
      ok-text="删除"
      cancel-text="取消"
      :ok-loading="deleting"
      :ok-button-props="{ status: 'danger' }"
      :cancel-button-props="{ disabled: deleting }"
      :mask-closable="!deleting"
      :closable="!deleting"
      :on-before-ok="handleDelete"
    >
      <p class="delete-dialog__text">
        删除后，原题、AI 分析、生成题与关联任务都会移除，且不可恢复。
      </p>
      <a-alert v-if="deleteError" type="error" show-icon>{{ deleteError }}</a-alert>
    </a-modal>
  </div>
</template>

<style scoped>
.page {
  display: block;
}

/* ------------------------------------------------------------------ record */
.record {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  animation: calm-fade-in 0.28s ease both;
}

.record__head {
  position: relative;
  padding: 20px 32px 24px;
  border-bottom: 1px solid var(--color-border);
}

.record__top {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.backlink {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--color-text-3);
  font-size: 13px;
  line-height: 22px;
}

.backlink:hover {
  color: var(--color-primary-active);
}

.backlink .icon {
  width: 14px;
  height: 14px;
}

.record__actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.record__identity {
  position: relative;
  z-index: 1;
  max-width: 62%;
  padding-top: 22px;
}

.record__kicker {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.record__kicker::before {
  content: '';
  width: 6px;
  height: 6px;
  flex: none;
  background: var(--color-primary);
}

.record__kicker-sep {
  color: var(--color-border-strong);
  font-weight: 400;
}

.record__kicker-en {
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.record__identity h1 {
  margin: 8px 0 0;
  font-size: 40px;
  line-height: 1.16;
  font-weight: 700;
  letter-spacing: -0.025em;
  text-wrap: pretty;
}

.record__meta {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px 9px;
  margin: 10px 0 0;
  color: var(--color-text-3);
  font-size: 13px;
  line-height: 22px;
}

.record__meta b {
  margin-right: 3px;
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: 15px;
  font-weight: 650;
  letter-spacing: -0.02em;
}

.record__sep {
  width: 1px;
  height: 12px;
  align-self: center;
  background: var(--color-border-strong);
}

.record__stamp {
  margin: 8px 0 0;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 18px;
  letter-spacing: 0.06em;
  font-variant-numeric: tabular-nums;
}

.record__art {
  position: absolute;
  bottom: -1px;
  left: 76%;
  z-index: 0;
  width: 210px;
  height: 118px;
  overflow: hidden;
  transform: translateX(-50%);
  pointer-events: none;
  -webkit-mask-image: linear-gradient(to bottom, #000 0%, #000 calc(100% - 20px), transparent 100%);
  mask-image: linear-gradient(to bottom, #000 0%, #000 calc(100% - 20px), transparent 100%);
}

.record__art-inner {
  position: absolute;
  top: 0;
  left: 50%;
  width: 180px;
  transform: translateX(-50%);
}

/* --------------------------------------------------------------- record grid */
.record__grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 280px;
  align-items: start;
}

.record__main {
  min-width: 0;
  padding: 0 32px;
  border-right: 1px solid var(--color-border);
}

.record__margin {
  position: sticky;
  top: 20px;
  min-width: 0;
  padding: 0 28px;
}

/* ------------------------------------------------------------------- bands */
.band {
  padding: 22px 0 26px;
  border-top: 1px solid var(--color-border);
}

.band:first-child {
  border-top: 0;
}

.band__head {
  position: relative;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 12px;
  margin-bottom: 16px;
  padding-left: 11px;
}

.band__head::before {
  content: '';
  position: absolute;
  top: 3px;
  left: 0;
  width: 3px;
  height: 22px;
  border-radius: 2px;
  background: var(--color-primary);
}

.band__no {
  flex: none;
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  line-height: 28px;
  letter-spacing: 0.08em;
}

.band__head h2 {
  margin: 0;
  font-size: 20px;
  line-height: 28px;
  font-weight: 650;
  letter-spacing: -0.01em;
}

.band__meta {
  margin-left: auto;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 20px;
  letter-spacing: 0.06em;
  white-space: nowrap;
}

.band__chip {
  margin-left: auto;
}

.band__refresh {
  margin-left: 2px;
  min-height: 30px;
}

.band__empty {
  margin: 14px 0 0;
  color: var(--color-text-3);
  font-size: 13px;
  line-height: 22px;
}

/* --------------------------------------------------------------------- stem */
.stem-layout {
  display: grid;
  gap: 18px;
}

.stem-layout--image {
  grid-template-columns: minmax(0, 1fr) 224px;
  align-items: start;
}

.stem {
  padding: 16px 20px;
  border-left: 2px solid var(--color-primary);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  background: var(--color-surface-subtle);
  color: var(--color-text-1);
  font-size: 17px;
  line-height: 30px;
  text-wrap: pretty;
}

.stem :deep(.markdown-renderer) {
  font-weight: 500;
}

.stem :deep(.markdown-renderer p) {
  margin-bottom: var(--space-2);
}

.stem :deep(.markdown-renderer > :last-child) {
  margin-bottom: 0;
}

.stem :deep(.katex-display) {
  margin: 6px 0;
}

.stem__image {
  width: 100%;
}

/* ------------------------------------------------------------------ options */
.options {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 26px;
  margin: 16px 0 0;
  padding: 14px 0 0;
  border-top: 1px dashed var(--color-border);
  list-style: none;
}

.options__item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
  font-size: 15px;
  line-height: 24px;
}

.options__item :deep(.markdown-renderer) {
  font-size: 15px;
  line-height: 24px;
}

.options__item :deep(.markdown-renderer p) {
  margin-bottom: 0;
}

.options__label {
  flex: none;
  min-width: 1.4em;
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 24px;
  font-weight: 600;
}

/* ----------------------------------------------------------------- answer */
.qa-strip {
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin-top: 22px;
  padding-top: 18px;
  border-top: 1px dashed var(--color-border-strong);
}

.qa-row {
  display: grid;
  grid-template-columns: 62px minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

.qa-row__label {
  display: flex;
  flex-direction: column;
  gap: 1px;
  color: var(--color-text-1);
  font-size: 13px;
  line-height: 20px;
  font-weight: 650;
}

.qa-row__label span {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 500;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.qa-row__body {
  min-width: 0;
  color: var(--color-text-2);
  font-size: 15px;
  line-height: 26px;
  text-wrap: pretty;
}

.qa-row__body :deep(.markdown-renderer p) {
  margin-bottom: var(--space-2);
}

.qa-row__body :deep(.markdown-renderer > :last-child) {
  margin-bottom: 0;
}

.qa-row--answer .qa-row__body {
  color: var(--color-text-1);
  font-size: 17px;
  line-height: 28px;
  font-weight: 500;
}

.qa-blanks {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 8px 0 0;
  list-style: none;
}

.qa-blank {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
}

.qa-blank__label {
  flex: none;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 26px;
}

/* ------------------------------------------------------------------ margin */
.margin-block {
  padding: 22px 0 24px;
  border-top: 1px solid var(--color-border);
  animation: calm-fade-in 0.26s ease both;
}

.margin-block:first-child {
  border-top: 0;
}

.margin-head {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  padding-left: 11px;
}

.margin-head::before {
  content: '';
  position: absolute;
  top: 3px;
  left: 0;
  width: 3px;
  height: 16px;
  border-radius: 2px;
  background: var(--color-primary);
}

.margin-head h2 {
  flex: none;
  margin: 0;
  font-size: 15px;
  line-height: 22px;
  font-weight: 650;
  letter-spacing: -0.01em;
  white-space: nowrap;
}

.margin-head__en {
  flex: none;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 500;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.margin-head__chip {
  margin-left: auto;
}

.margin-warn {
  margin-left: auto;
  padding: 1px 7px;
  border: 1px solid var(--color-warning-border);
  border-radius: 999px;
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.04em;
}

.margin-hint {
  margin: 9px 0 0;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 19px;
  text-wrap: pretty;
}

.margin-flow {
  margin: 16px 0 0;
  padding: 0;
  list-style: none;
}

.margin-flow__item {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding-bottom: 16px;
}

.margin-flow__item:last-child {
  padding-bottom: 0;
}

.margin-flow__item:not(:last-child)::before {
  content: '';
  position: absolute;
  top: 24px;
  bottom: 2px;
  left: 10.5px;
  width: 1px;
  background: var(--color-border);
}

.margin-flow__mark {
  display: grid;
  place-items: center;
  flex: none;
  width: 22px;
  height: 22px;
  border: 1px solid var(--color-success-border);
  border-radius: 50%;
  background: var(--color-success-soft);
  color: var(--color-success);
}

.margin-flow__mark .icon {
  width: 11px;
  height: 11px;
}

.margin-flow__body {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.margin-flow__title {
  color: var(--color-text-1);
  font-size: 14px;
  line-height: 22px;
  font-weight: 600;
}

.margin-flow__meta {
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 19px;
  text-wrap: pretty;
}

.margin-flow__state {
  flex: none;
  margin-left: auto;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 22px;
  letter-spacing: 0.02em;
}

.margin-cta {
  margin-top: 16px;
  min-height: 44px;
}

.margin-cta .icon {
  width: 14px;
  height: 14px;
}

.margin-select-wrap {
  position: relative;
  display: block;
  margin-top: 14px;
}

.margin-select {
  width: 100%;
  height: 40px;
  padding: 0 34px 0 12px;
  appearance: none;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text-1);
  font-size: 14px;
  line-height: 40px;
  cursor: pointer;
  transition:
    border-color 0.15s ease,
    box-shadow 0.15s ease;
}

.margin-select:hover {
  border-color: var(--color-text-3);
}

.margin-select:focus-visible {
  border-color: var(--color-primary);
  outline: 2px solid var(--color-primary-soft);
  outline-offset: 1px;
}

.margin-select:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.margin-select__icon {
  position: absolute;
  top: 50%;
  right: 11px;
  width: 14px;
  height: 14px;
  color: var(--color-text-3);
  transform: translateY(-50%);
  pointer-events: none;
}

.margin-error {
  margin: 10px 0 0;
  color: var(--color-danger-text);
  font-size: 12px;
  line-height: 19px;
  text-wrap: pretty;
}

.margin-block--book {
  margin-top: auto;
}

.margin-link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--color-border);
  color: var(--color-primary-active);
  font-size: 13px;
  line-height: 20px;
  font-weight: 600;
}

.margin-link:hover {
  color: var(--color-primary);
}

.margin-link span {
  transition: transform 0.16s ease;
}

.margin-link:hover span {
  transform: translateX(2px);
}

/* ------------------------------------------------------------------ similar */
.record__similar {
  padding: 22px 32px 28px;
  border-top: 1px solid var(--color-border);
}

.record__similar .band__head {
  margin-bottom: 14px;
}

.trio {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  align-items: stretch;
}

.empty-note {
  padding: 18px 20px;
  border: 1px dashed var(--color-border-strong);
  border-radius: var(--radius-lg);
  background: var(--color-surface-subtle);
}

.empty-note__title {
  color: var(--color-text-1);
  font-size: 14px;
  line-height: 22px;
  font-weight: 650;
}

.empty-note__text {
  margin-top: 4px;
  color: var(--color-text-3);
  font-size: 13px;
  line-height: 21px;
  text-wrap: pretty;
}

.gen-detail {
  max-height: 72vh;
  padding-right: 4px;
  overflow-y: auto;
}

.gen-detail__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin-bottom: 14px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--color-border);
}

.gen-detail__kicker {
  display: flex;
  align-items: baseline;
  gap: 8px;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 20px;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.gen-detail__no {
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.gen-detail__tags {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 4px;
}

.gen-detail__tags .tag {
  height: 22px;
  padding: 0 7px;
  font-size: 11px;
}

.gen-detail__stem {
  margin-top: 0;
}

.gen-detail__options {
  margin-top: 16px;
}

.gen-detail__qa {
  margin-top: 20px;
}

.gen-detail__empty {
  margin: 16px 0 0;
  color: var(--color-text-3);
  font-size: 13px;
  line-height: 21px;
}

.gen-detail__practice {
  margin: 14px 0 0;
  padding-top: 11px;
  border-top: 1px solid var(--color-border);
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 18px;
}

.delete-dialog__text {
  margin-bottom: var(--space-3);
  color: var(--color-text-2);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

@media (max-width: 1100px) {
  .record__grid {
    grid-template-columns: minmax(0, 1fr) 248px;
  }

  .record__margin {
    padding: 0 22px;
  }

  .margin-head {
    gap: 6px;
  }

  .margin-head__en {
    display: none;
  }
}

@media (max-width: 900px) {
  .record__head {
    padding: 16px 20px 20px;
  }

  .record__identity {
    max-width: 100%;
    padding-top: 16px;
  }

  .record__identity h1 {
    font-size: 30px;
    line-height: 1.2;
  }

  .record__art {
    display: none;
  }

  .record__grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .record__main {
    padding: 0 20px;
    border-right: 0;
  }

  .record__margin {
    position: static;
    padding: 0 20px;
    border-top: 1px solid var(--color-border);
  }

  .margin-block {
    padding: 18px 0;
  }

  .record__similar {
    padding: 20px;
  }

  .trio {
    grid-template-columns: minmax(0, 1fr);
  }

  .stem-layout--image {
    grid-template-columns: minmax(0, 1fr);
  }

  .options {
    grid-template-columns: minmax(0, 1fr);
  }

  .qa-row {
    grid-template-columns: 52px minmax(0, 1fr);
    gap: 12px;
  }

  .qa-row--answer .qa-row__body {
    font-size: 16px;
    line-height: 27px;
  }
}

@media (max-width: 767px) {
  .record__top {
    gap: 10px;
  }

  .record__actions {
    width: 100%;
    margin-left: 0;
  }

  .record__meta {
    gap: 6px 8px;
    font-size: 12px;
  }

  .record__meta b {
    font-size: 14px;
  }

  .record__sep {
    display: none;
  }

  .stem {
    padding: 14px 15px;
    font-size: 16px;
    line-height: 28px;
  }

  .band {
    padding: 18px 0 22px;
  }

  .band__head {
    gap: 8px 10px;
    margin-bottom: 14px;
  }

  .band__meta {
    margin-left: auto;
  }

  .band__chip {
    margin-left: auto;
  }
}
</style>
