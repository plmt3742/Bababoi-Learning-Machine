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
import type { GenerationTargetIndex, Task } from '../../api/types'
import StatusChip from '../common/StatusChip.vue'
import { latestTask } from '../../utils/task'
import {
  SEGMENT_INDEXES,
  latestSegmentTask,
  segmentGroupStatusLabel,
  summarizeSegments,
} from '../../utils/segments'
import { statusChipSpec, type StatusChipState } from '../../utils/statusChip'
import SegmentCard from './SegmentCard.vue'

type AnalysisState = 'waiting' | 'queued' | 'running' | 'done' | 'failed' | 'canceled'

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
    cancelingTaskId?: number | null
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
    cancelingTaskId: null,
    reanalyzing: false,
  },
)

const emit = defineEmits<{
  retry: [taskId: number]
  cancel: [taskId: number]
  regenerate: [index: GenerationTargetIndex]
  reanalyze: []
  stop: []
  refresh: []
  generate: []
  practice: []
}>()

const analysisTask = computed(() => latestTask(props.tasks, 'analysis'))
const segmentSummary = computed(() => summarizeSegments(props.tasks))
const displaySegmentTotal = computed(() =>
  segmentSummary.value.presentCount > 0 ? segmentSummary.value.presentCount : 3,
)
const segmentSlots = computed(() =>
  SEGMENT_INDEXES.map((index) => ({ index, task: latestSegmentTask(props.tasks, index) })),
)

const analysisState = computed<AnalysisState>(() => {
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

const analysisFailed = computed(
  () => analysisState.value === 'failed' && analysisTask.value !== null,
)
const analysisCanceled = computed(
  () => analysisState.value === 'canceled' && analysisTask.value !== null,
)
const analysisMeta = computed(() => {
  const task = analysisTask.value

  switch (analysisState.value) {
    case 'queued':
      return '排队中，等待开始'
    case 'running':
      return '正在提取考点与错误原因'
    case 'done':
      return props.analysisReady ? '分析结果已就绪' : '分析完成，正在同步结果'
    case 'failed':
      return task?.error_code ? `失败 · ${task.error_code}` : '分析没有成功完成'
    case 'canceled':
      return '分析已取消，可重新分析'
    default:
      return '等待任务开始'
  }
})

const generationActive = computed(
  () => segmentSummary.value.activeCount > 0 || props.generationRequested,
)
const syncPending = computed(
  () => segmentSummary.value.status === 'done' && props.generatedCount === 0,
)
const generationPending = computed(() => generationActive.value || syncPending.value)
const canPractice = computed(() => props.generatedCount > 0)
const showRefreshAction = computed(
  () =>
    !props.polling &&
    (segmentSummary.value.activeCount > 0 ||
      props.timedOut ||
      props.stopped ||
      Boolean(props.errorMessage)),
)

const overallTag = computed<StatusChipState>(() => {
  if (props.timedOut || props.stopped) {
    return { label: '已暂停', tone: 'warning', mark: 'half', pulse: false }
  }
  if (analysisFailed.value) {
    return { label: '需要处理', ...statusChipSpec('failed') }
  }
  if (
    props.polling ||
    generationPending.value ||
    segmentSummary.value.status === 'running' ||
    segmentSummary.value.status === 'queued'
  ) {
    return { label: '进行中', tone: 'primary', mark: 'dot', pulse: true }
  }
  if (segmentSummary.value.status === 'done') {
    return { label: '已完成', ...statusChipSpec('done') }
  }
  if (
    segmentSummary.value.status === 'canceled' ||
    segmentSummary.value.status === 'partial-canceled'
  ) {
    return {
      label: segmentGroupStatusLabel(segmentSummary.value.status),
      ...statusChipSpec(segmentSummary.value.status),
    }
  }
  if (segmentSummary.value.status === 'partial-failed') {
    return { label: segmentGroupStatusLabel('partial-failed'), ...statusChipSpec('partial-failed') }
  }
  if (segmentSummary.value.status === 'failed') {
    return { label: segmentGroupStatusLabel('failed'), ...statusChipSpec('failed') }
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
  return ''
})

function analysisIcon(state: AnalysisState): Component {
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
    default:
      return IconMinus
  }
}

function handleRetry(taskId: number): void {
  emit('retry', taskId)
}

function handleCancel(taskId: number): void {
  emit('cancel', taskId)
}

function handleRegenerate(index: GenerationTargetIndex): void {
  emit('regenerate', index)
}

function retryAnalysis(): void {
  if (analysisTask.value) emit('retry', analysisTask.value.id)
}

function reanalyze(): void {
  if (!props.reanalyzing) emit('reanalyze')
}
</script>

<template>
  <section class="segments-card" aria-labelledby="segments-progress-title">
    <div class="segments-card__head">
      <h2 id="segments-progress-title">处理进度</h2>
      <span class="segments-card__en" aria-hidden="true">Progress</span>
      <StatusChip v-bind="overallTag" />
    </div>

    <div class="segments-card__body">
      <div class="analysis-row" :class="`analysis-row--${analysisState}`">
        <span
          class="analysis-row__mark"
          :class="`analysis-row__mark--${analysisState}`"
          aria-hidden="true"
        >
          <component
            :is="analysisIcon(analysisState)"
            class="icon"
            :class="{ 'analysis-row__icon--spin': analysisState === 'running' }"
          />
        </span>
        <div class="analysis-row__body">
          <span class="analysis-row__title">AI 分析</span>
          <span class="analysis-row__meta">{{ analysisMeta }}</span>
        </div>
        <button
          v-if="analysisFailed && analysisTask"
          class="btn btn--quiet btn--sm analysis-row__retry"
          type="button"
          :disabled="retryingTaskId !== null"
          @click="retryAnalysis"
        >
          {{ retryingTaskId === analysisTask.id ? '重试中…' : '重试' }}
        </button>
        <button
          v-else-if="analysisCanceled"
          class="btn btn--quiet btn--sm analysis-row__retry"
          type="button"
          :disabled="reanalyzing"
          :aria-busy="reanalyzing"
          @click="reanalyze"
        >
          {{ reanalyzing ? '提交中…' : '重新分析' }}
        </button>
      </div>

      <div class="segments-head">
        <h3>相似题 · 分段生成</h3>
        <span class="segments-head__count"
          >{{ segmentSummary.doneCount }} / {{ displaySegmentTotal }} 段完成</span
        >
      </div>

      <div class="segment-stack">
        <SegmentCard
          v-for="slot in segmentSlots"
          :key="slot.index"
          :index="slot.index"
          :task="slot.task"
          :requested="generationRequested"
          :retrying="retryingTaskId === slot.task?.id"
          :retry-disabled="retryingTaskId !== null"
          :canceling="cancelingTaskId === slot.task?.id"
          @retry="handleRetry"
          @cancel="handleCancel"
          @regenerate="handleRegenerate"
        />
      </div>

      <div v-if="errorMessage" class="segments-error" role="alert">
        <p class="segments-error__title">
          进度刷新失败
          <span v-if="errorCode" class="segments-error__code">{{ errorCode }}</span>
        </p>
        <p class="segments-error__text">{{ errorMessage }}</p>
        <button class="btn btn--quiet btn--sm" type="button" @click="emit('refresh')">
          重试刷新
        </button>
      </div>

      <p v-if="progressNote" class="segments-note">{{ progressNote }}</p>

      <p class="segments-count">
        已生成 <strong>{{ generatedCount }}</strong> / 3 道相似题
      </p>

      <div class="segments-cta">
        <button
          v-if="canPractice"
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
          生成中…
        </button>
        <button
          v-else-if="analysisFailed"
          class="btn btn--danger btn--block"
          type="button"
          :disabled="retryingTaskId !== null"
          @click="retryAnalysis"
        >
          重试 AI 分析
        </button>
        <button
          v-else-if="analysisCanceled"
          class="btn btn--primary btn--block"
          type="button"
          :disabled="reanalyzing"
          :aria-busy="reanalyzing"
          @click="reanalyze"
        >
          {{ reanalyzing ? '提交中…' : '重新分析' }}
        </button>
        <button
          v-else
          class="btn btn--primary btn--block"
          type="button"
          :disabled="!analysisReady"
          :title="analysisReady ? undefined : 'AI 分析完成后即可生成相似题'"
          @click="emit('generate')"
        >
          {{
            segmentSummary.failedCount > 0 ? '重新生成整组（最多 3 道）' : '生成相似题（最多 3 道）'
          }}
        </button>
        <button
          v-if="canPractice && !generationActive"
          class="btn btn--quiet btn--sm segments-cta__regen"
          type="button"
          @click="emit('generate')"
        >
          重新生成整组
        </button>
      </div>

      <div v-if="polling || showRefreshAction" class="segments-subactions">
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
.segments-card {
  min-width: 0;
}

.segments-card__head {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 0 10px 11px;
}

.segments-card__head::before {
  content: '';
  position: absolute;
  top: 3px;
  left: 0;
  width: 3px;
  height: 16px;
  border-radius: 2px;
  background: var(--color-primary);
}

.segments-card__head h2 {
  flex: none;
  font-size: 15px;
  line-height: 22px;
  font-weight: 650;
  letter-spacing: -0.01em;
  white-space: nowrap;
}

.segments-card__en {
  flex: none;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 500;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.segments-card__head .tag {
  flex: none;
  margin-left: auto;
}

.segments-card__body {
  padding: 0;
}

.analysis-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin-top: 14px;
  padding: 0 0 10px;
  border: 0;
  border-bottom: 1px solid var(--color-border);
  border-radius: 0;
  background: transparent;
}

.analysis-row--failed {
  border-bottom-color: var(--color-danger-border);
  background: transparent;
}

.analysis-row__mark {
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

.analysis-row__mark .icon {
  width: 12px;
  height: 12px;
}

.analysis-row__mark--done {
  border-color: var(--color-success-border);
  background: var(--color-success-soft);
  color: var(--color-success);
}

.analysis-row__mark--queued,
.analysis-row__mark--running {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
}

.analysis-row__mark--failed {
  border-color: var(--color-danger-border);
  background: var(--color-surface);
  color: var(--color-danger);
}

.analysis-row__mark--canceled {
  border-style: dashed;
  background: var(--color-surface-subtle);
  color: var(--color-text-3);
}

.analysis-row__icon--spin {
  animation: segment-spin 1s linear infinite;
}

.analysis-row__body {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.analysis-row__title {
  color: var(--color-text-1);
  font-size: 14px;
  line-height: 22px;
  font-weight: 600;
}

.analysis-row__meta {
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
}

.analysis-row__retry {
  flex: none;
  min-height: 30px;
  margin: -4px -6px -4px auto;
}

.segments-head {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 10px;
  margin-top: 14px;
  margin-bottom: 2px;
  padding-top: 12px;
  border-top: 1px solid var(--color-border);
}

.segments-head h3 {
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 20px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

.segments-head__count {
  margin-left: auto;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 18px;
}

.segment-stack {
  display: flex;
  flex-direction: column;
  gap: 0;
}

.segments-error {
  margin-top: 12px;
  padding: 9px 12px;
  border: 0;
  border-left: 2px solid var(--color-danger);
  border-radius: 0;
  background: var(--color-danger-soft);
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 19px;
}

.segments-error__title {
  color: var(--color-text-1);
  font-weight: 600;
}

.segments-error__code {
  margin-left: 2px;
  color: var(--color-danger-text);
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  font-weight: 400;
}

.segments-error__text {
  margin-top: 2px;
  text-wrap: pretty;
}

.segments-error .btn {
  margin-top: var(--space-1);
  margin-left: calc(var(--space-2) * -1);
}

.segments-note {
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

.segments-count {
  margin-top: 12px;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 18px;
  letter-spacing: 0.02em;
}

.segments-count strong {
  color: var(--color-text-1);
  font-weight: 650;
}

.segments-cta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 10px;
}

.segments-cta .btn--block {
  min-height: 44px;
}

.segments-cta .btn--block .icon {
  width: 14px;
  height: 14px;
}

.segments-cta__regen {
  align-self: center;
  min-height: 32px;
}

.segments-subactions {
  display: flex;
  justify-content: center;
  margin-top: var(--space-2);
}

.segments-subactions .btn {
  min-height: 32px;
}

@keyframes segment-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .analysis-row__icon--spin {
    animation: none;
  }
}

@media (min-width: 901px) and (max-width: 1100px) {
  .segments-card__head {
    gap: 6px;
  }

  .segments-card__en {
    display: none;
  }
}
</style>
