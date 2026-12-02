<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { Message } from '@arco-design/web-vue'
import MarkdownRenderer from '../../common/MarkdownRenderer.vue'
import { analyzeQuestion, generateQuestions, getQuestion } from '../../../api/questions'
import { normalizeApiError } from '../../../api/errors'
import { questionTypeLabel } from '../../../utils/question'
import type { Question, QuestionCreateResult, QuestionDetail, TaskStatus } from '../../../api/types'

interface BatchItem {
  questionId: number
  taskId: number
  initial: Question
  status: TaskStatus
  percent: number
  detail: QuestionDetail | null
  errorText: string
  generating: boolean
  generatedCount: number
  generateError: string
}

const props = defineProps<{ results: QuestionCreateResult[] }>()
const emit = defineEmits<{
  settled: []
  active: []
  'entry-again': []
}>()

const items = ref<BatchItem[]>(
  props.results.map((result) => ({
    questionId: result.question.id,
    taskId: result.task_id,
    initial: result.question,
    status: 'queued',
    percent: 6,
    detail: null,
    errorText: '',
    generating: false,
    generatedCount: 0,
    generateError: '',
  })),
)

const selectedIds = ref<number[]>([])
const generatingBatch = ref(false)

let pollTimer: ReturnType<typeof setInterval> | null = null
let tickTimer: ReturnType<typeof setInterval> | null = null
let polling = false
let settledEmitted = false

function isFinished(item: BatchItem): boolean {
  return item.status === 'done' || item.status === 'failed' || item.status === 'canceled'
}

const doneCount = computed(() => items.value.filter((item) => item.status === 'done').length)
const failedCount = computed(
  () => items.value.filter((item) => item.status === 'failed' || item.status === 'canceled').length,
)
const pendingCount = computed(() => items.value.length - doneCount.value - failedCount.value)
const selectableItems = computed(() =>
  items.value.filter((item) => item.status === 'done' && item.generatedCount === 0),
)
const allSelectableSelected = computed(
  () =>
    selectableItems.value.length > 0 &&
    selectableItems.value.every((item) => selectedIds.value.includes(item.questionId)),
)
const generatedTotal = computed(() =>
  items.value.reduce((total, item) => total + item.generatedCount, 0),
)

function statusLabel(item: BatchItem): string {
  switch (item.status) {
    case 'queued':
      return '排队中'
    case 'running':
      return '分析中'
    case 'done':
      return '已完成'
    case 'failed':
      return '分析失败'
    case 'canceled':
      return '已取消'
    default:
      return '待分析'
  }
}

function itemQuestion(item: BatchItem): Question {
  return item.detail ?? item.initial
}

function itemOptions(item: BatchItem): NonNullable<Question['options']> {
  return itemQuestion(item).options ?? []
}

function knowledgePoints(item: BatchItem): string[] {
  const detail = item.detail
  if (!detail) return []
  const tags = detail.tags.map((tag) => tag.name)
  const analysed = detail.analysis?.knowledge_points ?? []
  return [...new Set([...tags, ...analysed].map((point) => point.trim()).filter(Boolean))].slice(
    0,
    6,
  )
}

function answerText(item: BatchItem): string {
  const detail = item.detail
  if (!detail) return ''
  return detail.answer_md || detail.analysis?.answer_md || ''
}

function explanationText(item: BatchItem): string {
  const detail = item.detail
  if (!detail) return ''
  return detail.explanation_md || detail.analysis?.explanation_md || ''
}

function stopTimers(): void {
  if (pollTimer !== null) {
    clearInterval(pollTimer)
    pollTimer = null
  }
  if (tickTimer !== null) {
    clearInterval(tickTimer)
    tickTimer = null
  }
}

function tick(): void {
  for (const item of items.value) {
    if (item.status === 'done') {
      item.percent = 100
      continue
    }
    if (isFinished(item)) continue
    const cap = item.status === 'running' ? 92 : 30
    const step = item.status === 'running' ? 2.2 : 0.6
    item.percent = Math.min(cap, item.percent + step)
  }
}

function finishTracking(): void {
  stopTimers()
  if (settledEmitted) return
  settledEmitted = true
  emit('settled')
}

async function pollOnce(): Promise<void> {
  if (polling) return
  polling = true
  const pending = items.value.filter((item) => !isFinished(item))

  if (pending.length === 0) {
    finishTracking()
    polling = false
    return
  }

  await Promise.all(
    pending.map(async (item) => {
      try {
        const detail = await getQuestion(item.questionId, { includeGenerated: true })
        const task =
          detail.tasks.find((entry) => entry.id === item.taskId) ??
          detail.tasks.find((entry) => entry.stage === 'analysis')
        if (!task) return

        item.status = task.status
        if (task.status === 'done') {
          item.detail = detail
          item.percent = 100
          item.errorText = ''
        } else if (task.status === 'failed' || task.status === 'canceled') {
          item.errorText = task.error_message || '分析失败，请重试'
        }
      } catch {
        // 单次轮询失败不代表任务失败：下一轮继续读同一个任务。
      }
    }),
  )

  if (items.value.every((item) => isFinished(item))) finishTracking()
  polling = false
}

function startTimers(): void {
  if (pollTimer === null) {
    pollTimer = setInterval(() => {
      void pollOnce()
    }, 1200)
  }
  if (tickTimer === null) {
    tickTimer = setInterval(tick, 500)
  }
  void pollOnce()
}

function toggleSelection(questionId: number, value: unknown): void {
  if (value !== true) {
    selectedIds.value = selectedIds.value.filter((id) => id !== questionId)
    return
  }
  if (selectedIds.value.includes(questionId)) return
  selectedIds.value = [...selectedIds.value, questionId]
}

function handleSelectAll(value: unknown): void {
  selectedIds.value = value === true ? selectableItems.value.map((item) => item.questionId) : []
}

async function retryItem(item: BatchItem): Promise<void> {
  try {
    const { task_id } = await analyzeQuestion(item.questionId)
    item.taskId = task_id
    item.status = 'queued'
    item.percent = 6
    item.errorText = ''
    item.detail = null
    settledEmitted = false
    emit('active')
    startTimers()
  } catch (cause) {
    item.errorText = normalizeApiError(cause).message
  }
}

async function generateSelected(): Promise<void> {
  if (generatingBatch.value) return
  const targets = items.value.filter(
    (item) =>
      item.status === 'done' &&
      item.generatedCount === 0 &&
      selectedIds.value.includes(item.questionId),
  )
  if (targets.length === 0) {
    Message.warning('请先勾选已分析完成的题目')
    return
  }

  generatingBatch.value = true
  let success = 0
  let failed = 0

  for (const item of targets) {
    item.generating = true
    item.generateError = ''
    try {
      const result = await generateQuestions(item.questionId)
      if (result.tasks.length === 0) throw new Error('生成任务未返回 tasks')
      item.generatedCount = result.tasks.length
      success += 1
    } catch (cause) {
      item.generateError = normalizeApiError(cause).message
      failed += 1
    } finally {
      item.generating = false
    }
  }

  generatingBatch.value = false
  if (success > 0) {
    Message.success(`已为 ${success} 道题创建生成任务（每题 3 段，超出并发会自动排队）`)
  }
  if (failed > 0) Message.warning(`${failed} 道题生成失败，请查看卡片里的原因后重试`)

  selectedIds.value = selectedIds.value.filter((id) => {
    const item = items.value.find((entry) => entry.questionId === id)
    return item ? item.generatedCount === 0 : false
  })
}

onMounted(startTimers)
onBeforeUnmount(stopTimers)
</script>

<template>
  <div class="batch-output">
    <div class="batch-toolbar">
      <div class="batch-toolbar__stats" aria-live="polite">
        <span class="batch-stat">
          <b>{{ items.length }}</b>
          道已保存
        </span>
        <span class="batch-stat batch-stat--done">
          <b>{{ doneCount }}</b>
          已完成
        </span>
        <span v-if="pendingCount > 0" class="batch-stat batch-stat--run">
          <b>{{ pendingCount }}</b>
          分析中
        </span>
        <span v-if="failedCount > 0" class="batch-stat batch-stat--error">
          <b>{{ failedCount }}</b>
          失败
        </span>
        <span v-if="generatedTotal > 0" class="batch-stat">
          <b>{{ generatedTotal }}</b>
          个生成任务
        </span>
      </div>

      <div class="batch-toolbar__actions">
        <a-checkbox
          :model-value="allSelectableSelected"
          :indeterminate="selectedIds.length > 0 && !allSelectableSelected"
          :disabled="selectableItems.length === 0"
          @update:model-value="handleSelectAll"
        >
          全选已完成
        </a-checkbox>
        <button
          class="btn btn--primary"
          type="button"
          :disabled="generatingBatch || selectedIds.length === 0"
          :aria-busy="generatingBatch"
          @click="generateSelected"
        >
          {{ generatingBatch ? '正在创建生成任务…' : `生成相似题（已选 ${selectedIds.length}）` }}
        </button>
      </div>
    </div>

    <p class="batch-note">
      每道题独立保存、独立分析；勾选已完成题目后可按每题 3
      道生成相似题。分析结果写回各自的题目，不会合并成一道。
    </p>

    <div class="batch-list">
      <article
        v-for="(item, index) in items"
        :key="item.questionId"
        class="batch-card"
        :class="{
          'is-done': item.status === 'done',
          'is-failed': item.status === 'failed' || item.status === 'canceled',
        }"
      >
        <header class="batch-card__head">
          <a-checkbox
            :model-value="selectedIds.includes(item.questionId)"
            :disabled="item.status !== 'done' || item.generatedCount > 0"
            :aria-label="`选择第 ${index + 1} 道题生成相似题`"
            @update:model-value="toggleSelection(item.questionId, $event)"
          />
          <span class="batch-card__no" aria-hidden="true">
            {{ String(index + 1).padStart(2, '0') }}
          </span>
          <span class="batch-card__type">{{
            questionTypeLabel(itemQuestion(item).question_type)
          }}</span>
          <span class="batch-card__subject">{{ itemQuestion(item).subject }}</span>
          <span class="batch-card__state" :class="`is-${item.status}`">
            <i aria-hidden="true"></i>{{ statusLabel(item) }}
          </span>
        </header>

        <div class="batch-card__body">
          <div class="batch-card__stem">
            <MarkdownRenderer :content="itemQuestion(item).content_md" />
          </div>
          <ol v-if="itemOptions(item).length" class="batch-options">
            <li v-for="option in itemOptions(item)" :key="option.label">
              <span class="batch-options__label">{{ option.label }}</span>
              <MarkdownRenderer :content="option.content_md" compact />
            </li>
          </ol>

          <div v-if="!isFinished(item)" class="batch-progress">
            <div
              class="batch-progress__bar"
              role="progressbar"
              :aria-valuenow="Math.round(item.percent)"
              aria-valuemin="0"
              aria-valuemax="100"
            >
              <i :style="{ width: `${item.percent}%` }"></i>
            </div>
            <p class="batch-progress__hint">
              {{
                item.status === 'running'
                  ? 'AI 正在读取题干、整理答案与解析…'
                  : '已入队，等待后台分析…'
              }}
            </p>
          </div>

          <div v-else-if="item.status !== 'done'" class="batch-error" role="alert">
            <span><b>分析没有完成。</b>{{ item.errorText || '任务失败，请重试。' }}</span>
            <button class="btn btn--outline btn--sm" type="button" @click="retryItem(item)">
              重试分析
            </button>
          </div>

          <div v-else class="batch-result">
            <div class="batch-result__meta">
              <span class="batch-result__label">知识点</span>
              <template v-if="knowledgePoints(item).length">
                <span v-for="point in knowledgePoints(item)" :key="point" class="batch-point">
                  {{ point }}
                </span>
              </template>
              <span v-else class="batch-muted">分析结果未给出知识点</span>
            </div>

            <section class="batch-answer">
              <p class="batch-answer__label">答案</p>
              <MarkdownRenderer v-if="answerText(item)" :content="answerText(item)" />
              <p v-else class="batch-muted">AI 没有返回答案，可打开题目后手动补充。</p>
            </section>

            <section class="batch-answer">
              <p class="batch-answer__label">解析</p>
              <MarkdownRenderer v-if="explanationText(item)" :content="explanationText(item)" />
              <p v-else class="batch-muted">AI 没有返回解析，可打开题目后手动补充。</p>
            </section>
          </div>

          <p v-if="item.generateError" class="batch-error-text" role="alert">
            生成相似题失败：{{ item.generateError }}
          </p>
        </div>

        <footer class="batch-card__foot">
          <p class="batch-card__hint">
            <template v-if="item.generatedCount > 0">
              已创建 {{ item.generatedCount }} 个生成任务，可在任务中心或题目详情查看。
            </template>
            <template v-else-if="item.status === 'done'">
              已分析完成；勾选后可和本批其它题一起生成相似题。
            </template>
            <template v-else>分析完成后可生成相似题。</template>
          </p>
          <div class="batch-card__actions">
            <RouterLink
              :to="{ path: `/questions/${item.questionId}`, query: { from: 'batch' } }"
              class="btn btn--outline btn--sm"
            >
              打开题目
            </RouterLink>
            <span v-if="item.generatedCount > 0" class="batch-generated">
              已生成 {{ item.generatedCount }} 段
            </span>
          </div>
        </footer>
      </article>
    </div>

    <div class="batch-foot">
      <p class="batch-foot__note">
        本批题目已分别入库。分析失败的题可以单独重试；生成任务在任务中心排队，超出并发会自动等待。
      </p>
      <div class="batch-foot__actions">
        <RouterLink to="/tasks" class="btn btn--outline">去任务中心</RouterLink>
        <button class="btn btn--outline" type="button" @click="emit('entry-again')">
          继续录入
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.batch-output {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.batch-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 18px;
  padding: 14px 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface-subtle);
}

.batch-toolbar__stats {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 16px;
}

.batch-stat {
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.batch-stat b {
  margin-right: 4px;
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

.batch-stat--done b {
  color: var(--color-success-text);
}

.batch-stat--run b {
  color: var(--color-primary);
}

.batch-stat--error b {
  color: var(--color-danger-text);
}

.batch-toolbar__actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.batch-note {
  margin: 0;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 19px;
  text-wrap: pretty;
}

.batch-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.batch-card {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  overflow: hidden;
}

.batch-card.is-done {
  border-color: var(--color-border);
}

.batch-card.is-failed {
  border-color: var(--color-danger-border);
}

.batch-card__head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 10px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
}

.batch-card__no {
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 650;
  letter-spacing: 0.08em;
}

.batch-card__type {
  padding: 2px 8px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface);
  color: var(--color-text-2);
  font-size: 11px;
  line-height: 17px;
}

.batch-card__subject {
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 18px;
}

.batch-card__state {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-left: auto;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 18px;
  white-space: nowrap;
}

.batch-card__state i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}

.batch-card__state.is-running {
  color: var(--color-primary);
}

.batch-card__state.is-running i {
  box-shadow: 0 0 0 4px var(--color-primary-soft);
}

.batch-card__state.is-done {
  color: var(--color-success-text);
}

.batch-card__state.is-failed {
  color: var(--color-danger-text);
}

.batch-card__body {
  padding: 16px;
}

.batch-card__stem {
  max-width: 76ch;
  color: var(--color-text-1);
  font-size: 14px;
  line-height: 23px;
  font-weight: 500;
  text-wrap: pretty;
}

.batch-card__stem :deep(.markdown-renderer) {
  color: inherit;
  font-size: inherit;
  line-height: inherit;
}

.batch-options {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 12px 0 0;
  padding: 0;
  list-style: none;
}

.batch-options li {
  display: flex;
  align-items: baseline;
  gap: 8px;
  color: var(--color-text-2);
  font-size: 13px;
  line-height: 21px;
}

.batch-options__label {
  flex: none;
  width: 18px;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
}

.batch-progress {
  margin-top: 14px;
}

.batch-progress__bar {
  height: 4px;
  border-radius: 999px;
  background: var(--color-border);
  overflow: hidden;
}

.batch-progress__bar i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--color-primary) 0%, #4f87ff 100%);
  transition: width 0.4s ease;
}

.batch-progress__hint {
  margin: 7px 0 0;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.batch-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 14px;
  padding: 10px 12px;
  border: 1px solid var(--color-danger-border);
  border-radius: var(--radius-md);
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  font-size: 12px;
  line-height: 19px;
}

.batch-error b {
  margin-right: 4px;
  font-weight: 600;
}

.batch-error-text {
  margin: 10px 0 0;
  color: var(--color-danger-text);
  font-size: 12px;
  line-height: 18px;
}

.batch-result {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px dashed var(--color-border);
}

.batch-result__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.batch-result__label {
  margin-right: 2px;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.batch-point {
  padding: 2px 8px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface-subtle);
  color: var(--color-text-2);
  font-size: 11px;
  line-height: 17px;
}

.batch-muted {
  margin: 0;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 19px;
}

.batch-answer {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr);
  gap: 2px 10px;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}

.batch-answer__label {
  margin: 0;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 21px;
  letter-spacing: 0.04em;
}

.batch-answer :deep(.markdown-renderer) {
  color: var(--color-text-1);
  font-size: 13px;
  line-height: 21px;
}

.batch-card__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 16px;
  padding: 10px 16px;
  border-top: 1px solid var(--color-border);
}

.batch-card__hint {
  margin: 0;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.batch-card__actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.batch-generated {
  color: var(--color-success-text);
  font-family: var(--font-mono);
  font-size: 11px;
  white-space: nowrap;
}

.batch-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 18px;
  padding-top: 2px;
}

.batch-foot__note {
  max-width: 62ch;
  margin: 0;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 19px;
  text-wrap: pretty;
}

.batch-foot__actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

@media (max-width: 767px) {
  .batch-toolbar,
  .batch-card__head,
  .batch-card__foot {
    padding-left: 12px;
    padding-right: 12px;
  }

  .batch-card__body {
    padding: 14px 12px;
  }

  .batch-answer {
    grid-template-columns: 1fr;
  }
}
</style>
