<script setup lang="ts">
import { computed } from 'vue'
import type { Component } from 'vue'
import {
  IconArrowRight,
  IconCheck,
  IconClockCircle,
  IconClose,
  IconLoading,
  IconMinus,
  IconRefresh,
} from '@arco-design/web-vue/es/icon'
import type { Task } from '../../api/types'
import StatusChip from '../common/StatusChip.vue'
import { hasActiveTasks, latestTask, taskErrorMessage } from '../../utils/task'
import { statusChipSpec, type StatusChipState } from '../../utils/statusChip'

type StepState = 'waiting' | 'queued' | 'running' | 'done' | 'failed' | 'canceled'

interface StepView {
  key: 'analysis' | 'quiz' | 'validation'
  title: string
  state: StepState
  meta: string
}

const props = withDefaults(
  defineProps<{
    tasks: Task[]
    polling?: boolean
    loading?: boolean
    timedOut?: boolean
    stopped?: boolean
    errorMessage?: string
    errorCode?: string
    generatedCount?: number
    analysisReady?: boolean
    generationRequested?: boolean
    retryingTaskId?: number | null
    reanalyzing?: boolean
  }>(),
  {
    polling: false,
    loading: false,
    timedOut: false,
    stopped: false,
    errorMessage: '',
    errorCode: '',
    generatedCount: 0,
    analysisReady: false,
    generationRequested: false,
    retryingTaskId: null,
    reanalyzing: false,
  },
)

const emit = defineEmits<{
  retry: [taskId: number]
  reanalyze: []
  stop: []
  refresh: []
  generate: []
  practice: []
}>()

const analysisTask = computed(() => latestTask(props.tasks, 'analysis'))
const quizTask = computed(() => latestTask(props.tasks, 'quiz'))
const hasActiveTask = computed(() => hasActiveTasks(props.tasks))

const analysisState = computed<StepState>(() => {
  const task = analysisTask.value

  if (props.analysisReady) {
    if (task?.status === 'queued' || task?.status === 'running') return task.status
    return 'done'
  }

  if (!task) return 'waiting'
  if (task.status === 'canceled') return 'canceled'
  if (task.status === 'failed') return 'failed'
  if (task.status === 'queued' || task.status === 'running') return task.status
  return 'done'
})

const quizState = computed<StepState>(() => {
  const task = quizTask.value

  if (task) {
    if (task.status === 'canceled') return 'canceled'
    if (task.status === 'failed') return 'failed'
    if (task.status === 'queued' || task.status === 'running') return task.status
    return 'done'
  }

  if (props.generationRequested) return 'queued'
  if (props.generatedCount > 0) return 'done'
  return 'waiting'
})

const validationState = computed<StepState>(() => {
  switch (quizState.value) {
    case 'running':
      return 'running'
    case 'queued':
      return 'queued'
    case 'done':
      return 'done'
    case 'failed':
    case 'canceled':
    case 'waiting':
      return 'waiting'
    default:
      return 'waiting'
  }
})

const blockingFailedTasks = computed<Task[]>(() => {
  const failed: Task[] = []

  if (analysisState.value === 'failed' && analysisTask.value) failed.push(analysisTask.value)
  if (quizState.value === 'failed' && quizTask.value) failed.push(quizTask.value)

  return failed
})

const hasFailure = computed(() => blockingFailedTasks.value.length > 0)
const primaryFailure = computed(() => blockingFailedTasks.value[0] ?? null)
const hasActiveProgress = computed(
  () =>
    analysisState.value === 'queued' ||
    analysisState.value === 'running' ||
    quizState.value === 'queued' ||
    quizState.value === 'running',
)
const syncPending = computed(
  () =>
    (analysisState.value === 'done' && !props.analysisReady) ||
    (quizState.value === 'done' && props.generatedCount === 0),
)
const generationActive = computed(
  () => quizState.value === 'queued' || quizState.value === 'running' || props.generationRequested,
)
const generationPending = computed(() => generationActive.value || syncPending.value)
const hasFinishedTask = computed(
  () => analysisState.value === 'done' || quizState.value === 'done' || props.generatedCount > 0,
)
const showRefreshAction = computed(
  () =>
    !props.polling &&
    (hasActiveTask.value || props.timedOut || props.stopped || Boolean(props.errorMessage)),
)

function formatClock(value: string | null | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''

  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date)
}

function formatDuration(
  start: string | null | undefined,
  finish: string | null | undefined,
): string {
  if (!start || !finish) return ''
  const startTime = new Date(start).getTime()
  const finishTime = new Date(finish).getTime()
  if (!Number.isFinite(startTime) || !Number.isFinite(finishTime)) return ''

  const seconds = Math.max(1, Math.round((finishTime - startTime) / 1000))
  if (seconds < 60) return `${seconds} 秒`

  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  return remainder > 0 ? `${minutes} 分 ${remainder} 秒` : `${minutes} 分`
}

function taskClock(task: Task | null): string {
  if (!task) return ''
  return formatClock(task.started_at ?? task.created_at)
}

function taskDuration(task: Task | null): string {
  if (!task) return ''
  return formatDuration(task.started_at ?? task.created_at, task.finished_at)
}

const analysisMeta = computed(() => {
  const task = analysisTask.value
  const time = taskClock(task)
  const duration = taskDuration(task)

  switch (analysisState.value) {
    case 'queued':
      return '排队中，等待开始'
    case 'running':
      return time ? `${time} · 分析中` : '正在提取考点与错误原因'
    case 'done':
      if (time && duration) return `${time} · 用时 ${duration}`
      if (time) return time
      return props.analysisReady ? '分析结果已就绪' : '分析完成，正在同步结果'
    case 'failed':
      return task?.error_code ? `失败 · ${task.error_code}` : '分析没有成功完成'
    case 'canceled':
      return '分析已取消，可重新分析'
    case 'waiting':
      return '等待任务开始'
    default:
      return '等待任务开始'
  }
})

const quizMeta = computed(() => {
  const task = quizTask.value
  const time = taskClock(task)

  switch (quizState.value) {
    case 'queued':
      return task ? '排队中，等待开始' : '生成任务已提交，等待状态同步'
    case 'running':
      return time ? `${time} · 正在生成 3 道题` : '正在生成 3 道题'
    case 'done':
      if (props.generatedCount > 0) {
        return time ? `${time} · ${props.generatedCount} 道` : `${props.generatedCount} 道相似题`
      }
      return '生成完成，正在同步结果'
    case 'failed':
      return task?.error_code ? `失败 · ${task.error_code}` : '生成没有成功完成'
    case 'canceled':
      return '生成任务已取消，可重新生成'
    case 'waiting':
      return props.analysisReady ? '等待生成' : '待分析完成'
    default:
      return '等待生成'
  }
})

const validationMeta = computed(() => {
  switch (validationState.value) {
    case 'queued':
      return '等待生成结果'
    case 'running':
      return '正在整理生成结果'
    case 'done':
      return props.generatedCount > 0 ? `${props.generatedCount} / 3 道已生成` : '等待结果同步'
    case 'failed':
      return '生成结果不可用'
    case 'waiting':
      if (hasFailure.value) return '等待失败任务重试'
      if (analysisState.value === 'canceled' || quizState.value === 'canceled') return '任务已取消'
      return props.analysisReady ? '等待生成任务开始' : '等待分析完成'
    default:
      return '等待生成结果'
  }
})

const steps = computed<StepView[]>(() => [
  {
    key: 'analysis',
    title: 'AI 分析',
    state: analysisState.value,
    meta: analysisMeta.value,
  },
  {
    key: 'quiz',
    title: '生成相似题',
    state: quizState.value,
    meta: quizMeta.value,
  },
  {
    key: 'validation',
    title: '完成',
    state: validationState.value,
    meta: validationMeta.value,
  },
])

const overallTag = computed<StatusChipState>(() => {
  if (props.timedOut || props.stopped) {
    return { label: '已暂停', tone: 'warning', mark: 'half', pulse: false }
  }
  if (hasActiveProgress.value || props.polling) {
    return { label: '进行中', tone: 'primary', mark: 'dot', pulse: true }
  }
  if (hasFailure.value) {
    return { label: '需要处理', ...statusChipSpec('failed') }
  }
  if (analysisState.value === 'canceled' || quizState.value === 'canceled') {
    return { label: '已取消', ...statusChipSpec('canceled') }
  }
  if (syncPending.value) {
    return { label: '进行中', tone: 'primary', mark: 'dot', pulse: true }
  }
  if (quizState.value === 'done' && props.generatedCount > 0) {
    return { label: '已完成', ...statusChipSpec('done') }
  }
  return { label: '等待中', ...statusChipSpec('waiting') }
})

const progressNote = computed(() => {
  if (props.timedOut) {
    return '等待超过 2 分钟，已暂停自动刷新；服务器任务可能仍在继续，可点击「刷新一次」查看最新状态。'
  }
  if (props.stopped) {
    return '已暂停自动刷新；服务器任务仍在继续，可点击「刷新一次」查看最新状态。'
  }
  if (props.polling || hasActiveProgress.value || props.generationRequested) {
    return '任务进行中时本页每 1.5 秒自动刷新；失败会显示错误码与重试。'
  }
  if (analysisState.value === 'canceled' || quizState.value === 'canceled') {
    return '任务已取消，可重新提交分析或生成；取消的任务不会再自动开始。'
  }
  if (hasFailure.value || hasFinishedTask.value) {
    return '当前任务已结束，刷新已停止。失败会显示错误码与重试。'
  }
  return '生成相似题后，任务状态会在这里更新；失败会显示错误码与重试。'
})

function stepIcon(state: StepState): Component {
  switch (state) {
    case 'done':
      return IconCheck
    case 'failed':
      return IconClose
    case 'queued':
      return IconClockCircle
    case 'running':
      return IconLoading
    case 'canceled':
      return IconMinus
    case 'waiting':
      return IconMinus
  }
}

function handleRetry(taskId: number): void {
  emit('retry', taskId)
}
</script>

<template>
  <section class="progress-card" aria-labelledby="progress-title">
    <div class="progress-card__head">
      <h2 id="progress-title">处理进度</h2>
      <span class="progress-card__en" aria-hidden="true">Progress</span>
      <StatusChip v-bind="overallTag" />
    </div>

    <div class="progress-card__body">
      <ol class="flow">
        <li
          v-for="step in steps"
          :key="step.key"
          class="flow__item"
          :class="`flow__item--${step.state}`"
        >
          <span class="flow__mark" :class="`flow__mark--${step.state}`" aria-hidden="true">
            <component
              :is="stepIcon(step.state)"
              class="icon"
              :class="{ 'flow__icon--spin': step.state === 'running' }"
            />
          </span>
          <div class="flow__body">
            <span class="flow__title">{{ step.title }}</span>
            <span class="flow__meta">{{ step.meta }}</span>
          </div>
        </li>
      </ol>

      <div v-for="task in blockingFailedTasks" :key="task.id" class="progress-error" role="alert">
        <p class="progress-error__title">
          {{ task.stage === 'analysis' ? 'AI 分析失败' : '相似题生成失败' }}
          <span v-if="task.error_code" class="progress-error__code">{{ task.error_code }}</span>
        </p>
        <p class="progress-error__text">{{ taskErrorMessage(task.error_code) }}</p>
        <button
          class="btn btn--quiet btn--sm"
          type="button"
          :disabled="retryingTaskId !== null"
          @click="handleRetry(task.id)"
        >
          {{ retryingTaskId === task.id ? '重试中…' : '重试' }}
        </button>
      </div>

      <div v-if="errorMessage" class="progress-error" role="alert">
        <p class="progress-error__title">
          进度刷新失败
          <span v-if="errorCode" class="progress-error__code">{{ errorCode }}</span>
        </p>
        <p class="progress-error__text">{{ errorMessage }}</p>
        <button class="btn btn--quiet btn--sm" type="button" @click="emit('refresh')">
          重试刷新
        </button>
      </div>

      <p class="progress-note">{{ progressNote }}</p>

      <p class="progress-count">
        已生成 <strong>{{ generatedCount }}</strong> / 3 道相似题
      </p>

      <div class="progress-cta">
        <button
          v-if="generatedCount > 0"
          class="btn btn--primary btn--block"
          type="button"
          @click="emit('practice')"
        >
          去练习 · {{ generatedCount }} 道相似题
          <IconArrowRight class="icon" />
        </button>
        <button
          v-else-if="generationPending"
          class="btn btn--primary btn--block"
          type="button"
          disabled
        >
          {{ quizState === 'running' ? '生成中…' : '等待生成…' }}
        </button>
        <button
          v-else-if="primaryFailure"
          class="btn btn--danger btn--block"
          type="button"
          :disabled="retryingTaskId !== null"
          @click="handleRetry(primaryFailure.id)"
        >
          {{ retryingTaskId === primaryFailure.id ? '重试中…' : '重试' }}
        </button>
        <button
          v-else-if="analysisState === 'canceled'"
          class="btn btn--primary btn--block"
          type="button"
          :disabled="reanalyzing"
          :aria-busy="reanalyzing"
          @click="emit('reanalyze')"
        >
          {{ reanalyzing ? '提交中…' : '重新分析' }}
        </button>
        <button
          v-else-if="quizState === 'canceled'"
          class="btn btn--primary btn--block"
          type="button"
          @click="emit('generate')"
        >
          重新生成
        </button>
        <button
          v-else
          class="btn btn--primary btn--block"
          type="button"
          :disabled="!analysisReady"
          :title="analysisReady ? undefined : 'AI 分析完成后即可生成相似题'"
          @click="emit('generate')"
        >
          生成相似题
        </button>
      </div>

      <div v-if="polling || showRefreshAction" class="progress-subactions">
        <button v-if="polling" class="btn btn--quiet btn--sm" type="button" @click="emit('stop')">
          暂停自动刷新
        </button>
        <button
          v-else
          class="btn btn--quiet btn--sm"
          type="button"
          :disabled="loading"
          @click="emit('refresh')"
        >
          <IconRefresh class="icon" />
          刷新一次
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.progress-card {
  min-width: 0;
}

.progress-card__head {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 0 10px 11px;
}

.progress-card__head::before {
  content: '';
  position: absolute;
  top: 3px;
  left: 0;
  width: 3px;
  height: 16px;
  border-radius: 2px;
  background: var(--color-primary);
}

.progress-card__head h2 {
  flex: none;
  font-size: 15px;
  line-height: 22px;
  font-weight: 650;
  letter-spacing: -0.01em;
  white-space: nowrap;
}

.progress-card__en {
  flex: none;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 500;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.progress-card__head .tag {
  flex: none;
  margin-left: auto;
}

.progress-card__body {
  padding: 0;
}

.flow {
  margin-top: var(--space-5);
}

.flow__item {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding-bottom: 18px;
}

.flow__item:last-child {
  padding-bottom: 0;
}

.flow__item:not(:last-child)::before {
  content: '';
  position: absolute;
  top: 24px;
  bottom: 2px;
  left: 10.5px;
  width: 1px;
  background: var(--color-border);
}

.flow__mark {
  position: relative;
  z-index: 1;
  display: grid;
  place-items: center;
  flex: none;
  width: 22px;
  height: 22px;
  border: 1px solid var(--color-border-strong);
  border-radius: 50%;
  background: var(--color-surface);
  color: var(--color-text-3);
}

.flow__mark .icon {
  width: 12px;
  height: 12px;
}

.flow__mark--done {
  border-color: var(--color-success-border);
  background: var(--color-success-soft);
  color: var(--color-success);
}

.flow__mark--queued,
.flow__mark--running {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
}

.flow__mark--failed {
  border-color: var(--color-danger-border);
  background: var(--color-danger-soft);
  color: var(--color-danger);
}

.flow__mark--canceled {
  border-style: dashed;
  background: var(--color-surface-subtle);
  color: var(--color-text-3);
}

.flow__icon--spin {
  animation: flow-spin 1s linear infinite;
}

.flow__body {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.flow__title {
  display: block;
  color: var(--color-text-1);
  font-size: 15px;
  line-height: 22px;
  font-weight: 600;
}

.flow__meta {
  display: block;
  margin-top: 1px;
  color: var(--color-text-3);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  text-wrap: pretty;
  overflow-wrap: anywhere;
}

.progress-error {
  margin-top: var(--space-4);
  padding: 10px var(--space-3);
  border: 1px solid var(--color-danger-border);
  border-radius: var(--radius-md);
  background: var(--color-danger-soft);
  color: var(--color-text-2);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.progress-error__title {
  color: var(--color-text-1);
  font-weight: 600;
}

.progress-error__code {
  margin-left: 2px;
  color: var(--color-danger-text);
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  font-weight: 400;
}

.progress-error__text {
  margin-top: 2px;
  text-wrap: pretty;
}

.progress-error .btn {
  margin-top: var(--space-1);
  margin-left: calc(var(--space-2) * -1);
}

.progress-note {
  margin-top: var(--space-4);
  padding: 9px 12px;
  border-left: 2px solid var(--color-border-strong);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  background: var(--color-surface-subtle);
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 19px;
  text-wrap: pretty;
}

.progress-count {
  margin-top: var(--space-4);
  color: var(--color-text-2);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.progress-count strong {
  color: var(--color-text-1);
  font-weight: 650;
}

.progress-cta {
  margin-top: 10px;
}

.progress-cta .btn {
  min-height: 44px;
}

.progress-cta .btn .icon {
  width: 14px;
  height: 14px;
}

.progress-subactions {
  display: flex;
  justify-content: center;
  margin-top: var(--space-2);
}

.progress-subactions .btn {
  min-height: 32px;
}

@keyframes flow-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .flow__icon--spin {
    animation: none;
  }
}

@media (min-width: 901px) and (max-width: 1100px) {
  .progress-card__head {
    gap: 6px;
  }

  .progress-card__en {
    display: none;
  }
}
</style>
