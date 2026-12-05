<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue'
import { useRouter } from 'vue-router'
import { Message } from '@arco-design/web-vue'
import { IconRefresh } from '@arco-design/web-vue/es/icon'
import '@arco-design/web-vue/es/message/style/css.js'
import EmptyState from '../components/common/EmptyState.vue'
import ErrorState from '../components/common/ErrorState.vue'
import MarkdownRenderer from '../components/common/MarkdownRenderer.vue'
import QuestionStemPreview from '../components/question/QuestionStemPreview.vue'
import StatusChip from '../components/common/StatusChip.vue'
import SegmentCard from '../components/ai/SegmentCard.vue'
import HomeMascot from '../components/home/HomeMascot.vue'
import { clearOrbStatus, setOrbStatus, type OrbStatus } from '../composables/useOrbStatus'
import { getDraft } from '../api/drafts'
import { generateQuestions, listAllQuestions } from '../api/questions'
import { cancelTask, retryTask } from '../api/tasks'
import { normalizeApiError } from '../api/errors'
import type { Draft, GenerationTargetIndex, QuestionListItem, Task, TaskStatus } from '../api/types'
import { useTaskPolling } from '../composables/useTaskPolling'
import { taskFailureMessage, taskStageLabel, taskStatusLabel } from '../utils/task'
import { parseApiTime } from '../utils/time'
import { questionTypeLabel } from '../utils/question'
import {
  SEGMENT_INDEXES,
  groupQuizSegmentTasks,
  isSegmentTask,
  latestSegmentTask,
  segmentGroupStatusLabel,
} from '../utils/segments'
import type { QuizSegmentGroup } from '../utils/segments'
import { statusChipSpec } from '../utils/statusChip'

type StatusFilter = 'all' | TaskStatus

type TaskRow =
  | {
      kind: 'task'
      key: string
      sortAt: string
      task: Task
      brief: QuestionListItem | null
    }
  | {
      kind: 'group'
      key: string
      sortAt: string
      group: QuizSegmentGroup
      brief: QuestionListItem | null
    }

interface TaskDayGroup {
  key: string
  label: string
  detail: string
  isToday: boolean
  rows: TaskRow[]
}

const STATUS_FILTERS: ReadonlyArray<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'queued', label: '排队中' },
  { value: 'running', label: '生成中' },
  { value: 'done', label: '完成' },
  { value: 'failed', label: '失败' },
  { value: 'canceled', label: '已取消' },
]

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const

const router = useRouter()

const {
  tasks,
  polling: isPolling,
  loading: tasksLoading,
  timedOut: pollingTimedOut,
  error: pollingError,
  lastUpdatedAt,
  start: startTaskPolling,
  refresh: refreshTasks,
} = useTaskPolling({ intervalMs: 2000, timeoutMs: 120_000 })

const statusFilter = ref<StatusFilter>('all')
const draft = ref<Draft | null>(null)
const draftLoaded = ref(false)
const draftLoading = ref(false)
const draftError = ref('')
const retryingTaskId = ref<number | null>(null)
const cancelingTaskId = ref<number | null>(null)
const manualRefreshing = ref(false)
const expandedGroups = ref<Set<number>>(new Set())

/**
 * 任务列表一次取回整页题目索引，而不是给每条任务逐个请求详情。
 * 真实账号下任务可达上百条，逐题请求会把首屏拖慢一个数量级。
 */
const questionIndex = ref<Record<number, QuestionListItem>>({})
const questionIndexLoaded = ref(false)
const questionIndexLoading = ref(false)
const questionIndexFailed = ref(false)
const unresolvedQuestionIds = new Set<number>()

function collectQuestionIds(): number[] {
  const ids = new Set<number>()

  for (const task of tasks.value) ids.add(task.question_id)
  for (const group of groupQuizSegmentTasks(tasks.value)) ids.add(group.questionId)

  return [...ids]
}

async function ensureQuestionIndex(force = false): Promise<void> {
  if (questionIndexLoading.value) return

  const ids = collectQuestionIds()
  if (ids.length === 0) return

  const missing = ids.filter((id) => !questionIndex.value[id])

  if (!force) {
    if (questionIndexLoaded.value && missing.length === 0) return
    if (questionIndexFailed.value) return
    if (missing.length > 0 && missing.every((id) => unresolvedQuestionIds.has(id))) return
  }

  for (const id of missing) unresolvedQuestionIds.add(id)
  questionIndexLoading.value = true
  questionIndexFailed.value = false

  try {
    const result = await listAllQuestions({ sort: 'created_at_desc' })
    const next: Record<number, QuestionListItem> = { ...questionIndex.value }
    for (const item of result.items) next[item.id] = item
    questionIndex.value = next
    questionIndexLoaded.value = true
    for (const id of ids) {
      if (next[id]) unresolvedQuestionIds.delete(id)
    }
  } catch {
    questionIndexFailed.value = true
  } finally {
    questionIndexLoading.value = false
  }
}

watch(tasks, () => void ensureQuestionIndex(), { immediate: true })

const taskRows = computed<TaskRow[]>(() => {
  const rows: TaskRow[] = []

  for (const task of tasks.value) {
    if (isSegmentTask(task)) continue
    rows.push({
      kind: 'task',
      key: `task-${task.id}`,
      sortAt: task.created_at,
      task,
      brief: questionIndex.value[task.question_id] ?? null,
    })
  }

  for (const group of groupQuizSegmentTasks(tasks.value)) {
    rows.push({
      kind: 'group',
      key: `group-${group.questionId}`,
      sortAt: group.latestCreatedAt,
      group,
      brief: questionIndex.value[group.questionId] ?? null,
    })
  }

  return rows.sort((left, right) => right.sortAt.localeCompare(left.sortAt))
})

function matchesStatusFilter(row: TaskRow, filter: StatusFilter): boolean {
  if (filter === 'all') return true
  if (row.kind === 'task') return row.task.status === filter

  if (filter === 'failed') {
    return row.group.status === 'failed' || row.group.status === 'partial-failed'
  }
  if (filter === 'canceled') {
    return row.group.status === 'canceled' || row.group.status === 'partial-canceled'
  }
  if (filter === 'queued') {
    return row.group.status === 'queued' || row.group.status === 'waiting'
  }
  return row.group.status === filter
}

const filteredRows = computed(() =>
  taskRows.value.filter((row) => matchesStatusFilter(row, statusFilter.value)),
)

const filterCounts = computed<Record<StatusFilter, number>>(() => {
  const counts: Record<StatusFilter, number> = {
    all: taskRows.value.length,
    queued: 0,
    running: 0,
    done: 0,
    failed: 0,
    canceled: 0,
  }

  for (const row of taskRows.value) {
    if (row.kind === 'task') {
      counts[row.task.status] += 1
      continue
    }

    if (row.group.status === 'failed' || row.group.status === 'partial-failed') {
      counts.failed += 1
    } else if (row.group.status === 'canceled' || row.group.status === 'partial-canceled') {
      counts.canceled += 1
    } else if (row.group.status === 'waiting') {
      counts.queued += 1
    } else {
      counts[row.group.status] += 1
    }
  }

  return counts
})

const activeCount = computed(() => filterCounts.value.queued + filterCounts.value.running)

const taskOrbStatus = computed<OrbStatus | null>(() => {
  if (pollingError.value) {
    return {
      mode: 'error',
      label: '任务刷新失败',
      description: '自动刷新暂停，可手动刷新查看最新进度。',
      progress: 100,
    }
  }

  if (pollingTimedOut.value && activeCount.value > 0) {
    return {
      mode: 'error',
      label: '等待刷新超时',
      description: '任务可能仍在后台生成，可手动刷新查看。',
      progress: 100,
    }
  }

  if (filterCounts.value.running > 0) {
    return {
      mode: 'generating',
      label: 'AI 任务运行中',
      description: `正在跟踪 ${filterCounts.value.running} 条进行中的任务。`,
      progress: null,
    }
  }

  if (filterCounts.value.queued > 0) {
    return {
      mode: 'thinking',
      label: '任务排队中',
      description: `等待 ${filterCounts.value.queued} 条任务开始处理。`,
      progress: null,
    }
  }

  return null
})

watchEffect(() => {
  setOrbStatus('tasks', taskOrbStatus.value)
})

const initialLoading = computed(() => {
  if (!draftLoaded.value) return true
  if (lastUpdatedAt.value !== null) return false
  return tasksLoading.value && !pollingError.value
})

const liveStatusText = computed(() => {
  if (isPolling.value) return '自动刷新中 · 每 2 秒'
  if (pollingTimedOut.value) return '等待超时，自动刷新已暂停'
  if (pollingError.value) return '自动刷新失败'
  if (tasks.value.length === 0) return '等待任务'
  return '所有任务已结束'
})

const liveStatusTone = computed<'live' | 'paused' | 'error' | 'idle'>(() => {
  if (isPolling.value) return 'live'
  if (pollingTimedOut.value) return 'paused'
  if (pollingError.value) return 'error'
  return 'idle'
})

const lastUpdatedText = computed(() => {
  if (!lastUpdatedAt.value) return ''
  return `更新于 ${formatClock(lastUpdatedAt.value.toISOString())}`
})

const draftContent = computed(() => {
  const rawContent = draft.value?.content.content_md
  return typeof rawContent === 'string' ? rawContent.trim() : ''
})

const draftExcerpt = computed(() => {
  const rawSubject = draft.value?.content.subject
  if (typeof rawSubject === 'string' && rawSubject.trim()) {
    return `${rawSubject.trim()} · 未完成的录入草稿`
  }
  return '有未完成的录入草稿'
})

const draftUpdatedAt = computed(() => (draft.value ? formatShortTime(draft.value.updated_at) : ''))

const streamMeta = computed(() => {
  if (statusFilter.value === 'all') return `共 ${filteredRows.value.length} 条 · 按创建时间倒序`
  return `显示 ${filteredRows.value.length} / ${taskRows.value.length} 条`
})

const todayKey = toDayKey(new Date())

function toDate(value: string | null | undefined): Date | null {
  if (!value) return null
  const date = parseApiTime(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function toDayKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

/** Row timestamps live under a day header, so the row itself only needs the clock. */
function formatClock(value: string | null | undefined): string {
  const date = typeof value === 'string' ? toDate(value) : value
  if (!date) return '—'
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
}

function formatShortTime(value: string | null | undefined): string {
  const date = toDate(value)
  if (!date) return '—'
  return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(
    date.getMinutes(),
  )}`
}

function dayGroupFor(row: TaskRow): { key: string; label: string; detail: string } {
  const date = toDate(row.sortAt) ?? new Date()
  const key = toDayKey(date)
  const monthDay = `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
  const weekday = WEEKDAYS[date.getDay()]

  if (key === todayKey) return { key, label: '今天', detail: `${monthDay} · ${weekday}` }
  if (key === toDayKey(new Date(Date.now() - 86_400_000))) {
    return { key, label: '昨天', detail: `${monthDay} · ${weekday}` }
  }
  return { key, label: monthDay, detail: weekday }
}

function dayGroups(rows: TaskRow[]): TaskDayGroup[] {
  const groups: TaskDayGroup[] = []
  const byKey = new Map<string, TaskDayGroup>()

  for (const row of rows) {
    const info = dayGroupFor(row)
    let group = byKey.get(info.key)
    if (!group) {
      group = { ...info, isToday: info.key === todayKey, rows: [] }
      byKey.set(info.key, group)
      groups.push(group)
    }
    group.rows.push(row)
  }

  return groups
}

/**
 * Terminal tasks measure from start to finish; active tasks never turn the
 * elapsed wall-clock time into a stale, ever-growing duration.
 */
function formatTaskDuration(task: Task): string {
  if (task.status === 'queued') return '等待开始'
  if (task.status === 'running') return '自动刷新'
  if (task.status === 'canceled') return '已取消'

  const finishedAt = toDate(task.finished_at)
  const startedAt = toDate(task.started_at) ?? toDate(task.created_at)
  if (!finishedAt || !startedAt) return '已结束'

  const seconds = Math.max(0, Math.round((finishedAt.getTime() - startedAt.getTime()) / 1000))
  if (seconds < 60) return `${seconds} 秒`

  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return rest === 0 ? `${minutes} 分` : `${minutes} 分 ${rest} 秒`
}

function taskStatusText(status: TaskStatus): string {
  if (status === 'running') return '生成中'
  return taskStatusLabel(status)
}

function rowQuestionId(row: TaskRow): number {
  return row.kind === 'task' ? row.task.question_id : row.group.questionId
}

function rowSortAt(row: TaskRow): string {
  return row.sortAt
}

function rowKind(row: TaskRow): string {
  if (row.kind === 'group') return '相似题生成'
  return row.task.stage === 'analysis' ? 'AI 分析' : '相似题生成'
}

function rowTag(row: TaskRow): string {
  if (row.kind === 'group') return '三段'
  if (typeof row.task.target_index === 'number') return `第 ${row.task.target_index} 段`
  return ''
}

function rowStatusLabel(row: TaskRow): string {
  if (row.kind === 'group') return segmentGroupStatusLabel(row.group.status)
  return taskStatusText(row.task.status)
}

function rowStatusSpec(row: TaskRow) {
  return statusChipSpec(row.kind === 'group' ? row.group.status : row.task.status)
}

function rowStage(row: TaskRow): string {
  if (row.kind === 'group') {
    const total = row.group.presentCount > 0 ? row.group.presentCount : 3
    return `生题 ${row.group.doneCount}/${total}`
  }
  return taskStageLabel(row.task.stage)
}

function rowMetaLabel(row: TaskRow): string {
  return row.kind === 'group' ? '进度' : '耗时'
}

function rowMetaValue(row: TaskRow): string {
  if (row.kind === 'task') return formatTaskDuration(row.task)

  switch (row.group.status) {
    case 'queued':
    case 'running':
      return '自动刷新'
    case 'done':
    case 'partial-failed':
    case 'failed':
    case 'canceled':
    case 'partial-canceled': {
      const total = row.group.presentCount > 0 ? row.group.presentCount : 3
      return `${row.group.doneCount} / ${total} 段完成`
    }
    default:
      return '等待开始'
  }
}

function rowFailed(row: TaskRow): boolean {
  if (row.kind === 'task') return row.task.status === 'failed'
  return row.group.status === 'failed' || row.group.status === 'partial-failed'
}

function rowPartial(row: TaskRow): boolean {
  return row.kind === 'group' && row.group.status === 'partial-failed'
}

function groupSegmentTotal(group: QuizSegmentGroup): number {
  return group.presentCount > 0 ? group.presentCount : 3
}

function isGroupExpanded(questionId: number): boolean {
  return expandedGroups.value.has(questionId)
}

function toggleGroup(questionId: number): void {
  const next = new Set(expandedGroups.value)
  if (next.has(questionId)) next.delete(questionId)
  else next.add(questionId)
  expandedGroups.value = next
}

function groupSegmentTask(group: QuizSegmentGroup, index: GenerationTargetIndex): Task | null {
  return latestSegmentTask(group.tasks, index)
}

function isSegmentRetrying(group: QuizSegmentGroup, index: GenerationTargetIndex): boolean {
  const task = groupSegmentTask(group, index)
  return task !== null && retryingTaskId.value === task.id
}

async function loadDraft(): Promise<void> {
  if (draftLoading.value) return

  draftError.value = ''
  draftLoading.value = true

  try {
    draft.value = await getDraft()
  } catch (cause) {
    draftError.value = normalizeApiError(cause).message
  } finally {
    draftLoading.value = false
    draftLoaded.value = true
  }
}

async function handleRefresh(): Promise<void> {
  if (manualRefreshing.value) return

  manualRefreshing.value = true
  try {
    await Promise.all([refreshTasks(), loadDraft(), ensureQuestionIndex(true)])
  } finally {
    manualRefreshing.value = false
  }
}

async function handleRetry(taskId: number): Promise<void> {
  if (retryingTaskId.value !== null) return

  retryingTaskId.value = taskId

  try {
    await retryTask(taskId)
    Message.success('已重新提交任务')
    startTaskPolling()
  } catch (cause) {
    Message.error(normalizeApiError(cause).message)
  } finally {
    retryingTaskId.value = null
  }
}

async function handleCancel(taskId: number): Promise<void> {
  if (cancelingTaskId.value !== null) return

  cancelingTaskId.value = taskId

  try {
    const canceled = await cancelTask(taskId)
    tasks.value = tasks.value.map((task) => (task.id === canceled.id ? canceled : task))
    Message.success('已取消排队')
  } catch (cause) {
    Message.error(normalizeApiError(cause).message)
  } finally {
    cancelingTaskId.value = null
  }
}

async function handleRegenerate(questionId: number, index: GenerationTargetIndex): Promise<void> {
  try {
    await generateQuestions(questionId, { target_index: index })
    await refreshTasks()
    Message.success('已重新提交该段生成')
  } catch (cause) {
    Message.error(normalizeApiError(cause).message)
  }
}

function handleEmptyAction(): void {
  if (statusFilter.value === 'all') {
    void router.push('/questions/new')
    return
  }

  statusFilter.value = 'all'
}

onMounted(() => {
  startTaskPolling()
  void loadDraft()
})

onBeforeUnmount(() => {
  clearOrbStatus('tasks')
})
</script>

<template>
  <div class="page">
    <div
      v-if="initialLoading"
      class="loading"
      role="status"
      aria-live="polite"
      aria-label="正在加载任务"
    >
      <section class="desk desk--skeleton" aria-hidden="true">
        <div class="desk__head">
          <div class="desk__top">
            <span class="sk sk--kicker"></span>
            <span class="sk sk--tools"></span>
          </div>
          <span class="sk sk--title"></span>
          <span class="sk sk--desc"></span>
        </div>
        <div class="desk__stats">
          <div v-for="index in 4" :key="index" class="stat">
            <span class="sk sk--label"></span>
            <span class="sk sk--value"></span>
          </div>
          <div class="mix">
            <span class="sk sk--label"></span>
            <span class="sk sk--bar"></span>
          </div>
        </div>
      </section>

      <div class="loading__stream" aria-hidden="true">
        <span class="sk sk--band"></span>
        <span v-for="index in 5" :key="index" class="sk sk--row"></span>
      </div>
    </div>

    <template v-else>
      <section class="desk" aria-labelledby="task-center-title">
        <header class="desk__head">
          <div class="desk__top">
            <p class="desk__kicker">
              <span class="desk__kicker-mark" aria-hidden="true"></span>
              <span>任务台账</span>
              <span class="desk__kicker-sep" aria-hidden="true">·</span>
              <span class="desk__kicker-en">Task Ledger</span>
            </p>
            <div class="desk__tools">
              <p class="live" :class="`live--${liveStatusTone}`" role="status">
                <span class="live__dot" aria-hidden="true"></span>
                <span class="live__text">{{ liveStatusText }}</span>
                <span v-if="lastUpdatedText" class="live__stamp">{{ lastUpdatedText }}</span>
              </p>
              <button
                class="btn btn--outline btn--sm desk__refresh"
                type="button"
                :disabled="manualRefreshing"
                :aria-busy="manualRefreshing"
                @click="handleRefresh"
              >
                <IconRefresh aria-hidden="true" />
                {{ manualRefreshing ? '刷新中…' : '刷新' }}
              </button>
            </div>
          </div>

          <div class="desk__identity">
            <h1 id="task-center-title">任务中心</h1>
            <p class="desk__desc">跟踪 AI 分析与生题进度；失败可重试，进行中自动刷新。</p>
          </div>

          <div class="desk__art" aria-hidden="true">
            <div class="desk__art-inner">
              <HomeMascot />
            </div>
          </div>
        </header>

        <div class="desk__stats">
          <div class="stat">
            <span class="stat__label">全部任务</span>
            <span class="stat__value">
              <b>{{ filterCounts.all }}</b
              ><small>条</small>
            </span>
          </div>
          <div class="stat">
            <span class="stat__label">进行中</span>
            <span class="stat__value">
              <b>{{ activeCount }}</b
              ><small>条</small>
            </span>
          </div>
          <div class="stat">
            <span class="stat__label">已完成</span>
            <span class="stat__value">
              <b>{{ filterCounts.done }}</b
              ><small>条</small>
            </span>
          </div>
          <div class="stat">
            <span class="stat__label">失败</span>
            <span class="stat__value">
              <b>{{ filterCounts.failed }}</b
              ><small>条</small>
            </span>
          </div>

          <div class="mix">
            <div class="mix__head">
              <span class="mix__title">任务构成</span>
              <span class="mix__meta">按状态</span>
            </div>
            <span
              class="mix__bar"
              :class="{ 'is-empty': filterCounts.all === 0 }"
              aria-hidden="true"
            >
              <i
                v-if="filterCounts.done"
                class="is-done"
                :style="{ flexGrow: filterCounts.done }"
              />
              <i v-if="activeCount" class="is-active" :style="{ flexGrow: activeCount }" />
              <i
                v-if="filterCounts.failed"
                class="is-failed"
                :style="{ flexGrow: filterCounts.failed }"
              />
              <i
                v-if="filterCounts.canceled"
                class="is-canceled"
                :style="{ flexGrow: filterCounts.canceled }"
              />
            </span>
            <p class="mix__legend">
              <span><i class="is-done" aria-hidden="true" />完成 {{ filterCounts.done }}</span>
              <span><i class="is-active" aria-hidden="true" />进行中 {{ activeCount }}</span>
              <span><i class="is-failed" aria-hidden="true" />失败 {{ filterCounts.failed }}</span>
              <span v-if="filterCounts.canceled"
                ><i class="is-canceled" aria-hidden="true" />已取消
                {{ filterCounts.canceled }}</span
              >
            </p>
          </div>
        </div>
      </section>

      <RouterLink v-if="draft" class="draft" to="/questions/new">
        <span class="tag tag--draft">草稿</span>
        <span class="draft__body">
          <span class="draft__title">未完成草稿 · 继续编辑</span>
          <span class="draft__excerpt">
            <QuestionStemPreview
              v-if="draftContent"
              :content="draftContent"
              :limit="80"
              :lines="2"
              fallback="草稿题干还没写完，点继续编辑补全。"
            />
            <template v-else>{{ draftExcerpt }}</template>
          </span>
        </span>
        <span class="draft__meta">
          <time class="draft__time" :datetime="draft.updated_at">{{ draftUpdatedAt }}</time>
          <span class="draft__go">
            继续编辑
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="m9 6 6 6-6 6" />
            </svg>
          </span>
        </span>
      </RouterLink>

      <div v-if="draftError" class="notice" role="alert">
        <span>草稿加载失败：{{ draftError }}</span>
        <button
          class="btn btn--quiet btn--sm"
          type="button"
          :disabled="draftLoading"
          :aria-busy="draftLoading"
          @click="loadDraft"
        >
          重试
        </button>
      </div>

      <div v-if="pollingError && tasks.length > 0" class="notice notice--error" role="alert">
        <span>
          任务刷新失败：{{ pollingError.message }}
          <code class="notice__code">{{ pollingError.code }}</code>
        </span>
        <button class="btn btn--quiet btn--sm" type="button" @click="handleRefresh">重试</button>
      </div>

      <ErrorState
        v-if="pollingError && tasks.length === 0"
        title="任务列表加载失败"
        :message="pollingError.message"
        :code="pollingError.code"
        @retry="handleRefresh"
      />

      <EmptyState
        v-else-if="taskRows.length === 0"
        title="暂无任务"
        description="录入错题后会自动创建 AI 分析任务，生成相似题也会在这里显示进度。"
        action-label="去录入错题"
        @action="handleEmptyAction"
      />

      <section v-else class="stream" aria-labelledby="task-stream-title">
        <header class="stream__head">
          <span class="stream__no" aria-hidden="true">01</span>
          <h2 id="task-stream-title">任务流</h2>
          <span class="stream__meta">{{ streamMeta }}</span>
        </header>

        <div class="filters" role="group" aria-label="按任务状态筛选">
          <button
            v-for="option in STATUS_FILTERS"
            :key="option.value"
            type="button"
            class="filter"
            :aria-pressed="statusFilter === option.value"
            @click="statusFilter = option.value"
          >
            {{ option.label }}
            <span class="filter__count">{{ filterCounts[option.value] }}</span>
          </button>
        </div>

        <div v-if="filteredRows.length === 0" class="stream-empty">
          <p>当前筛选下暂无任务。</p>
          <button class="btn btn--outline btn--sm" type="button" @click="statusFilter = 'all'">
            查看全部任务
          </button>
        </div>

        <div v-else class="days">
          <section
            v-for="group in dayGroups(filteredRows)"
            :key="group.key"
            class="day"
            :aria-label="`${group.label}的任务`"
          >
            <header class="day__head">
              <span class="day__mark" :class="{ 'is-today': group.isToday }" aria-hidden="true" />
              <h3>{{ group.label }}</h3>
              <span class="day__detail">{{ group.detail }}</span>
              <span class="day__count">{{ group.rows.length }} 条</span>
            </header>

            <ul class="rows">
              <li
                v-for="(row, rowIndex) in group.rows"
                :key="row.key"
                :style="{ '--row-index': Math.min(rowIndex, 8) }"
              >
                <article
                  class="row"
                  :class="{
                    'row--failed': rowFailed(row),
                    'row--partial': rowPartial(row),
                    'row--group': row.kind === 'group',
                  }"
                >
                  <header class="row__head">
                    <span class="row__kind">
                      <i aria-hidden="true" />
                      {{ rowKind(row) }}
                    </span>
                    <span v-if="rowTag(row)" class="row__tag">{{ rowTag(row) }}</span>
                    <template v-if="row.brief">
                      <span class="row__sep" aria-hidden="true">·</span>
                      <span class="row__subject">{{ row.brief.subject }}</span>
                      <span class="row__type">{{
                        questionTypeLabel(row.brief.question_type)
                      }}</span>
                    </template>

                    <span class="row__right">
                      <StatusChip :label="rowStatusLabel(row)" v-bind="rowStatusSpec(row)" />
                      <time class="row__time" :datetime="rowSortAt(row)">
                        {{ formatClock(rowSortAt(row)) }}
                      </time>
                    </span>
                  </header>

                  <div class="row__body">
                    <div class="row__main">
                      <RouterLink
                        class="row__stem"
                        :to="`/questions/${rowQuestionId(row)}`"
                        :aria-label="`查看题目：${row.brief?.excerpt ?? '题目'}`"
                      >
                        <MarkdownRenderer v-if="row.brief" :content="row.brief.excerpt" compact />
                        <span v-else class="row__stem-fallback">查看题目</span>
                      </RouterLink>

                      <p v-if="rowFailed(row)" class="row__error">
                        <template v-if="row.kind === 'task'">
                          <code v-if="row.task.error_code" class="row__error-code">
                            {{ row.task.error_code }}
                          </code>
                          <span>{{ taskFailureMessage(row.task) }}</span>
                          <span v-if="row.task.retry_index > 0" class="row__error-meta">
                            第 {{ row.task.retry_index + 1 }} 次尝试
                          </span>
                        </template>
                        <template v-else>
                          <span> {{ row.group.failedCount }} 段生成失败，展开后可逐段重试。 </span>
                        </template>
                      </p>
                    </div>

                    <dl class="row__meta">
                      <div class="row__meta-item">
                        <dt>阶段</dt>
                        <dd>{{ rowStage(row) }}</dd>
                      </div>
                      <div class="row__meta-item">
                        <dt>{{ rowMetaLabel(row) }}</dt>
                        <dd>{{ rowMetaValue(row) }}</dd>
                      </div>
                    </dl>

                    <div class="row__act">
                      <template v-if="row.kind === 'group'">
                        <button
                          class="row__toggle"
                          type="button"
                          :aria-expanded="isGroupExpanded(row.group.questionId)"
                          :aria-controls="`task-segments-${row.group.questionId}`"
                          :aria-label="
                            isGroupExpanded(row.group.questionId) ? '收起三段生成' : '展开三段生成'
                          "
                          @click="toggleGroup(row.group.questionId)"
                        >
                          <svg
                            class="row__chevron"
                            :class="{ 'is-open': isGroupExpanded(row.group.questionId) }"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="1.8"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            aria-hidden="true"
                          >
                            <path d="m6 9 6 6 6-6" />
                          </svg>
                        </button>
                      </template>

                      <template v-else-if="row.task.status === 'failed'">
                        <button
                          class="btn btn--danger btn--sm"
                          type="button"
                          :disabled="retryingTaskId !== null"
                          :aria-busy="retryingTaskId === row.task.id"
                          @click="handleRetry(row.task.id)"
                        >
                          {{ retryingTaskId === row.task.id ? '重试中…' : '重试' }}
                        </button>
                      </template>

                      <template v-else-if="row.task.status === 'queued'">
                        <button
                          class="btn btn--quiet btn--sm"
                          type="button"
                          :disabled="cancelingTaskId === row.task.id"
                          :aria-busy="cancelingTaskId === row.task.id"
                          @click="handleCancel(row.task.id)"
                        >
                          {{ cancelingTaskId === row.task.id ? '取消中…' : '取消排队' }}
                        </button>
                      </template>

                      <RouterLink
                        v-else
                        class="row__go"
                        :to="`/questions/${row.task.question_id}`"
                        aria-label="查看题目"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="1.8"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          aria-hidden="true"
                        >
                          <path d="m9 5 7 7-7 7" />
                        </svg>
                      </RouterLink>
                    </div>
                  </div>

                  <Transition name="segments-reveal">
                    <div
                      v-if="row.kind === 'group' && isGroupExpanded(row.group.questionId)"
                      :id="`task-segments-${row.group.questionId}`"
                      class="row__segments"
                    >
                    <div class="row__segments-head">
                      <span class="row__segments-title">三段并发生成</span>
                      <span class="row__segments-count">
                        {{ row.group.doneCount }} / {{ groupSegmentTotal(row.group) }} 段完成
                        <template v-if="row.group.failedCount > 0">
                          · {{ row.group.failedCount }} 段失败
                        </template>
                        <template v-if="row.group.canceledCount > 0">
                          · {{ row.group.canceledCount }} 段已取消
                        </template>
                      </span>
                    </div>
                    <div class="segment-grid">
                      <SegmentCard
                        v-for="index in SEGMENT_INDEXES"
                        :key="index"
                        :index="index"
                        :task="groupSegmentTask(row.group, index)"
                        :retrying="isSegmentRetrying(row.group, index)"
                        :retry-disabled="retryingTaskId !== null"
                        :canceling="cancelingTaskId === groupSegmentTask(row.group, index)?.id"
                        compact
                        @retry="handleRetry"
                        @cancel="handleCancel"
                        @regenerate="handleRegenerate(row.group.questionId, $event)"
                      />
                    </div>
                    </div>
                  </Transition>
                </article>
              </li>
            </ul>
          </section>
        </div>

        <p class="stream__foot">
          共 {{ filteredRows.length }} 条记录 · 生题任务按题目折叠 · 任务结束后自动停止刷新
        </p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

/* ------------------------------------------------------------------ desk */
.desk {
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
}

.desk:not(.desk--skeleton) {
  animation: calm-rise-in 0.34s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.desk:not(.desk--skeleton) .stat {
  animation: calm-fade-in 0.32s ease both;
}

.desk:not(.desk--skeleton) .stat:nth-child(2) {
  animation-delay: 40ms;
}

.desk:not(.desk--skeleton) .stat:nth-child(3) {
  animation-delay: 80ms;
}

.desk:not(.desk--skeleton) .stat:nth-child(4) {
  animation-delay: 120ms;
}

.desk:not(.desk--skeleton) .mix {
  animation: calm-fade-in 0.36s ease 140ms both;
}

.desk__head {
  position: relative;
  padding: 24px 32px 26px;
}

.desk__top {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.desk__kicker {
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

.desk__kicker-mark {
  width: 6px;
  height: 6px;
  flex: none;
  background: var(--color-primary);
}

.desk__kicker-sep {
  color: var(--color-border-strong);
  font-weight: 400;
}

.desk__kicker-en {
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.desk__tools {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 14px;
}

.live {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.live__dot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 50%;
  background: var(--color-text-3);
}

.live--live .live__dot {
  background: var(--color-success);
  box-shadow: 0 0 0 3px var(--color-success-soft);
  animation: task-live-pulse 1.8s ease-in-out infinite;
}

.live--live .live__text {
  color: var(--color-success-text);
}

.live--paused .live__dot {
  background: var(--color-warning);
}

.live--paused .live__text {
  color: var(--color-warning-text);
}

.live--error .live__dot {
  background: var(--color-danger);
}

.live--error .live__text {
  color: var(--color-danger-text);
}

.live__stamp {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.desk__refresh:disabled :deep(svg) {
  animation: task-refresh-spin 0.9s linear infinite;
}

.desk__identity {
  position: relative;
  z-index: 1;
  max-width: 60%;
  padding-top: 18px;
}

.desk__identity h1 {
  margin: 0;
  color: var(--color-text-1);
  font-size: 40px;
  line-height: 1.12;
  font-weight: 700;
  letter-spacing: -0.025em;
}

.desk__desc {
  max-width: 560px;
  margin: 8px 0 0;
  color: var(--color-text-2);
  font-size: 15px;
  line-height: 24px;
  text-wrap: pretty;
}

.desk__art {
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

.desk__art-inner {
  position: absolute;
  top: 0;
  left: 50%;
  width: 180px;
  transform: translateX(-50%);
}

/* ----------------------------------------------------------------- stats */
.desk__stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(92px, 0.55fr)) minmax(260px, 1.6fr);
  border-top: 1px solid var(--color-border);
}

.stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 16px 24px 18px;
}

.stat + .stat {
  border-left: 1px solid var(--color-border);
}

.stat__label {
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.stat__value {
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: 30px;
  line-height: 38px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.03em;
}

.stat__value small {
  margin-left: 5px;
  color: var(--color-text-3);
  font-family: var(--font-sans);
  font-size: 12px;
  font-weight: 400;
  letter-spacing: 0;
}

.mix {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 8px;
  min-width: 0;
  padding: 16px 24px 18px;
  border-left: 1px solid var(--color-border);
}

.mix__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
}

.mix__title {
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 18px;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.mix__meta {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 18px;
  letter-spacing: 0.08em;
}

.mix__bar {
  display: flex;
  width: 100%;
  height: 6px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--color-page-deep);
}

.mix__bar.is-empty {
  background: var(--color-page-deep);
}

.mix__bar i {
  display: block;
  height: 100%;
  min-width: 2px;
  transition: flex-grow 0.45s cubic-bezier(0.22, 1, 0.36, 1);
}

.mix__bar .is-done,
.mix__legend .is-done {
  background: var(--color-success);
}

.mix__bar .is-active,
.mix__legend .is-active {
  background: var(--color-primary);
}

.mix__bar .is-failed,
.mix__legend .is-failed {
  background: var(--color-danger);
}

.mix__bar .is-canceled,
.mix__legend .is-canceled {
  background: var(--color-border-strong);
}

.mix__legend {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 14px;
  margin: 0;
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 18px;
}

.mix__legend span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.mix__legend i {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 1px;
}

/* ------------------------------------------------------------- draft/notice */
.draft {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  color: inherit;
  transition: border-color 0.15s ease;
  animation: calm-rise-in 0.3s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.draft:hover {
  border-color: var(--color-border-strong);
  color: inherit;
}

.draft__body {
  display: flex;
  flex: 1 1 280px;
  flex-direction: column;
  min-width: 0;
}

.draft__title {
  color: var(--color-text-1);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  font-weight: 600;
}

.draft__excerpt {
  color: var(--color-text-3);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  overflow-wrap: anywhere;
}

.draft__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-left: auto;
  color: var(--color-text-3);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.draft__time {
  font-family: var(--font-mono);
  font-size: var(--text-sm);
}

.draft__go {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--color-primary-active);
  font-weight: 500;
}

.draft:hover .draft__go {
  color: var(--color-primary);
}

.draft__go svg {
  width: 15px;
  height: 15px;
}

.notice {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
  color: var(--color-text-2);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.notice--error {
  border-color: var(--color-danger-border);
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
}

.notice__code {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
}

/* ----------------------------------------------------------------- stream */
.stream {
  animation: calm-fade-in 0.26s ease both;
}

.stream__head {
  position: relative;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 12px;
  padding-left: 11px;
}

.stream__head::before {
  content: '';
  position: absolute;
  top: 3px;
  left: 0;
  width: 3px;
  height: 22px;
  border-radius: 2px;
  background: var(--color-primary);
}

.stream__no {
  flex: none;
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  line-height: 28px;
  letter-spacing: 0.08em;
}

.stream__head h2 {
  margin: 0;
  font-size: 20px;
  line-height: 28px;
  font-weight: 650;
  letter-spacing: -0.01em;
}

.stream__meta {
  margin-left: auto;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 20px;
  letter-spacing: 0.06em;
  white-space: nowrap;
}

.filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--color-border);
}

.filter {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 11px;
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-text-2);
  font-size: 14px;
  line-height: 1;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease,
    color 0.15s ease;
}

.filter:hover {
  background: var(--color-fill);
  color: var(--color-text-1);
}

.filter[aria-pressed='true'] {
  border-color: var(--color-primary-border);
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
  font-weight: 600;
}

.filter__count {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}

.filter[aria-pressed='true'] .filter__count {
  color: var(--color-primary-active);
}

.days {
  display: flex;
  flex-direction: column;
  gap: 26px;
  margin-top: 18px;
}

.stream-empty {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: var(--space-3);
  margin-top: 18px;
  padding: var(--space-5);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
}

.stream-empty p {
  margin: 0;
  color: var(--color-text-2);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.day__head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 2px 9px;
  border-bottom: 1px solid var(--color-border);
}

.day__mark {
  width: 6px;
  height: 6px;
  flex: none;
  background: var(--color-border-strong);
}

.day__mark.is-today {
  background: var(--color-primary);
}

.day__head h3 {
  margin: 0;
  color: var(--color-text-1);
  font-size: 16px;
  line-height: 24px;
  font-weight: 650;
}

.day__detail {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 20px;
  letter-spacing: 0.04em;
}

.day__count {
  margin-left: auto;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 20px;
  font-variant-numeric: tabular-nums;
}

.rows {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
}

/* -------------------------------------------------------------------- row */
.row {
  position: relative;
  overflow: hidden;
  padding: 14px 18px 15px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease;
  animation: calm-rise-in 0.3s cubic-bezier(0.22, 1, 0.36, 1) both;
  animation-delay: calc(var(--row-index, 0) * 26ms);
}

.row::before {
  content: '';
  position: absolute;
  top: 10px;
  bottom: 10px;
  left: 0;
  width: 2px;
  border-radius: 2px;
  background: var(--color-primary);
  transform: scaleY(0);
  transform-origin: center;
  transition: transform 0.18s ease;
}

.row:hover {
  border-color: var(--color-border-strong);
  background: var(--color-surface-hover);
}

.row:hover::before,
.row:focus-within::before {
  transform: scaleY(1);
}

.row--failed {
  border-color: var(--color-danger-border);
}

.row--failed::before {
  background: var(--color-danger);
  transform: scaleY(1);
}

.row--partial {
  border-color: var(--color-warning-border);
}

.row--partial::before {
  background: var(--color-warning);
  transform: scaleY(1);
}

.row__head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.row__kind {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 18px;
  font-weight: 600;
  letter-spacing: 0.04em;
  white-space: nowrap;
}

.row__kind i {
  width: 2px;
  height: 12px;
  flex: none;
  border-radius: 1px;
  background: var(--color-primary);
}

.row--failed .row__kind i {
  background: var(--color-danger);
}

.row--partial .row__kind i {
  background: var(--color-warning);
}

.row__tag {
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 6px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
}

.row__sep {
  color: var(--color-border-strong);
  font-size: 12px;
  line-height: 18px;
}

.row__subject {
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
}

.row__type {
  padding: 0 6px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 17px;
  white-space: nowrap;
}

.row__right {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
}

.row__time {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 18px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.row__body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 210px 52px;
  align-items: center;
  gap: 18px;
  margin-top: 8px;
}

.row__main {
  min-width: 0;
}

.row__stem {
  display: block;
  color: var(--color-text-1);
  font-size: 15px;
  line-height: 24px;
  font-weight: 500;
  overflow-wrap: anywhere;
}

.row__stem:hover {
  color: var(--color-primary-active);
}

.row__stem :deep(p) {
  display: -webkit-box;
  overflow: hidden;
  margin: 0;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.row__stem :deep(p ~ p) {
  display: none;
}

.row__stem :deep(.katex-display) {
  display: inline;
  margin: 0;
}

.row__stem-fallback {
  color: var(--color-text-3);
  font-weight: 400;
}

.row__error {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 9px;
  margin: 5px 0 0;
  color: var(--color-danger-text);
  font-size: 12px;
  line-height: 19px;
  overflow-wrap: anywhere;
}

.row__error-code {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 650;
}

.row__error-meta {
  color: var(--color-text-3);
}

.row__meta {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
  margin: 0;
  padding-left: 18px;
  border-left: 1px solid var(--color-border);
}

.row__meta-item {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.row__meta dt {
  flex: none;
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 18px;
  letter-spacing: 0.04em;
}

.row__meta dd {
  min-width: 0;
  margin: 0;
  overflow: hidden;
  color: var(--color-text-2);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 18px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.row__act {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
}

.row__go,
.row__toggle {
  display: grid;
  width: 40px;
  height: 40px;
  flex: none;
  place-items: center;
  border: 0;
  border-radius: 50%;
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
  transition:
    background-color 0.16s ease,
    color 0.16s ease,
    transform 0.12s ease-out;
}

.row__go svg {
  width: 20px;
  height: 20px;
}

.row__toggle {
  background: var(--color-surface-subtle);
  color: var(--color-text-2);
  box-shadow: inset 0 0 0 1px var(--color-border);
}

.row__chevron {
  width: 18px;
  height: 18px;
  transition: transform 0.18s ease;
}

.row__chevron.is-open {
  transform: rotate(180deg);
}

.row:hover .row__go,
.row__go:focus-visible {
  background: var(--color-primary);
  color: var(--color-on-primary);
}

.row:hover .row__toggle,
.row__toggle:focus-visible,
.row__toggle[aria-expanded='true'] {
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
  box-shadow: inset 0 0 0 1px var(--color-primary-border);
}

.row__act .btn {
  min-height: 34px;
  padding: 0 12px;
  white-space: nowrap;
}

/* -------------------------------------------------------------- segments */
.row__segments {
  margin-top: 13px;
  padding: 12px 14px 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}

.segments-reveal-enter-active,
.segments-reveal-leave-active {
  transition:
    opacity 0.2s ease,
    transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
}

.segments-reveal-enter-from,
.segments-reveal-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

.row__segments-head {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 2px 10px;
  margin-bottom: 4px;
}

.row__segments-title {
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 20px;
  font-weight: 650;
}

.row__segments-count {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 20px;
  letter-spacing: 0.04em;
}

.segment-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}

.stream__foot {
  margin: 14px 0 0;
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 18px;
}

/* ---------------------------------------------------------------- skeleton */
.loading {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.desk--skeleton .desk__head {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sk {
  display: block;
  border-radius: 3px;
  background: linear-gradient(90deg, #f2f3f5 25%, #e7eaee 37%, #f2f3f5 63%);
  background-size: 400% 100%;
  animation: task-skeleton-shimmer 1.3s ease infinite;
}

.sk--kicker {
  width: 118px;
  height: 10px;
}

.sk--tools {
  width: 260px;
  height: 32px;
  margin-left: auto;
}

.sk--title {
  width: 190px;
  height: 42px;
  margin-top: 8px;
}

.sk--desc {
  width: min(440px, 70%);
  height: 14px;
}

.desk--skeleton .desk__stats {
  padding: 16px 24px 18px;
}

.desk--skeleton .stat {
  padding: 0;
}

.desk--skeleton .stat + .stat {
  padding-left: 24px;
}

.sk--label {
  width: 52px;
  height: 9px;
}

.sk--value {
  width: 64px;
  height: 28px;
  margin-top: 6px;
}

.desk--skeleton .mix {
  padding: 0;
  border-left: 0;
}

.sk--bar {
  width: 100%;
  height: 8px;
  margin-top: 8px;
}

.loading__stream {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sk--band {
  width: 180px;
  height: 22px;
  margin-bottom: 8px;
}

.sk--row {
  height: 88px;
  border-radius: var(--radius-lg);
}

/* ------------------------------------------------------------------ motion */
@keyframes task-live-pulse {
  0%,
  100% {
    opacity: 1;
  }

  50% {
    opacity: 0.35;
  }
}

@keyframes task-refresh-spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes task-skeleton-shimmer {
  0% {
    background-position: 100% 50%;
  }

  100% {
    background-position: 0 50%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .live--live .live__dot,
  .sk,
  .desk__refresh:disabled :deep(svg) {
    animation: none;
  }

  .row::before,
  .row__chevron,
  .row__go,
  .row__toggle {
    transition: none;
  }
}

/* ------------------------------------------------------------- responsive */
@media (max-width: 1024px) {
  .desk__stats {
    grid-template-columns: repeat(4, minmax(78px, 0.5fr)) minmax(220px, 1.4fr);
  }

  .stat {
    padding: 14px 18px 16px;
  }

  .mix {
    padding: 14px 18px 16px;
  }

  .row__body {
    grid-template-columns: minmax(0, 1fr) 180px 52px;
    gap: 14px;
  }
}

@media (max-width: 900px) {
  .desk__head {
    padding: 20px 22px 22px;
  }

  .desk__identity {
    max-width: 100%;
    padding-top: 16px;
  }

  .desk__identity h1 {
    font-size: 32px;
  }

  .desk__art {
    display: none;
  }

  .desk__stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .stat:nth-child(3) {
    border-left: 0;
    border-top: 1px solid var(--color-border);
  }

  .stat:nth-child(4) {
    border-top: 1px solid var(--color-border);
  }

  .mix {
    grid-column: 1 / -1;
    border-top: 1px solid var(--color-border);
    border-left: 0;
  }

  .row__body {
    grid-template-columns: minmax(0, 1fr) 52px;
    grid-template-areas:
      'main act'
      'meta meta';
    align-items: start;
    gap: 10px 14px;
  }

  .row__main {
    grid-area: main;
  }

  .row__meta {
    grid-area: meta;
    flex-direction: row;
    flex-wrap: wrap;
    gap: 4px 22px;
    padding: 9px 0 0;
    border-top: 1px solid var(--color-border);
    border-left: 0;
  }

  .row__meta-item {
    gap: 6px;
  }

  .row__act {
    grid-area: act;
  }

  .row__segments {
    margin-top: 12px;
  }
}

@media (max-width: 767px) {
  .page {
    gap: var(--space-3);
  }

  .desk__head {
    padding: 18px 16px 20px;
  }

  .desk__top {
    align-items: flex-start;
    flex-direction: column;
    gap: 10px;
  }

  .desk__tools {
    width: 100%;
    justify-content: space-between;
    gap: 8px;
  }

  .live {
    row-gap: 2px;
  }

  .desk__identity {
    padding-top: 14px;
  }

  .desk__identity h1 {
    font-size: 30px;
    line-height: 36px;
  }

  .desk__desc {
    margin-top: 6px;
    font-size: var(--text-sm);
    line-height: 22px;
  }

  .desk__stats {
    padding: 0;
  }

  .stat {
    padding: 12px 16px 13px;
  }

  .stat__value {
    font-size: 24px;
    line-height: 32px;
  }

  .mix {
    padding: 12px 16px 14px;
  }

  .draft {
    align-items: flex-start;
  }

  .draft__meta {
    width: 100%;
    justify-content: space-between;
    margin-left: 0;
  }

  .stream__meta {
    width: 100%;
    margin-left: 0;
  }

  .filters {
    row-gap: 6px;
    padding-bottom: 10px;
  }

  .filter {
    padding: 0 9px;
  }

  .day__head {
    flex-wrap: wrap;
    row-gap: 2px;
  }

  .row {
    padding: 13px 14px 14px;
  }

  .row__right {
    width: 100%;
    margin-left: 0;
    justify-content: flex-end;
    gap: 8px;
  }

  .row__body {
    margin-top: 7px;
  }

  .row__stem {
    font-size: 14px;
    line-height: 23px;
  }

  .row__go,
  .row__toggle {
    width: 38px;
    height: 38px;
  }

  .row__segments {
    padding: 10px 10px 8px;
  }

  .segment-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
  }

  .stream__foot {
    margin-top: 10px;
  }

  .stream-empty {
    padding: var(--space-4);
  }

  .sk--tools {
    width: 200px;
  }

  .desk--skeleton .desk__stats {
    padding: 14px 16px;
  }
}
</style>
