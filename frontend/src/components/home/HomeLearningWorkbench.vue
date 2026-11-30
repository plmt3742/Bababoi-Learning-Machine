<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { IconRefresh } from '@arco-design/web-vue/es/icon'
import type {
  MasteryStatus,
  QuestionListItem,
  StatsOverview,
  StatsWeakKnowledgePoint,
} from '../../api/types'
import MarkdownRenderer from '../common/MarkdownRenderer.vue'
import {
  masteryStatusLabel,
  knowledgePointDescription,
  questionTypeLabel,
} from '../../utils/question'
import { fillRecentSevenDays, formatStatsTime, summarizeTrend } from '../../utils/stats'
import HomePulseChart from './HomePulseChart.vue'
import HomeMascot from './HomeMascot.vue'

const props = withDefaults(
  defineProps<{
    stats: StatsOverview | null
    weakPoints: StatsWeakKnowledgePoint[]
    focusQuestion: QuestionListItem | null
    refreshing: boolean
    statsErrorText?: string
    questionErrorText?: string
  }>(),
  { statsErrorText: '', questionErrorText: '' },
)

const emit = defineEmits<{ refresh: [] }>()
const router = useRouter()

const MASTERY_TAG_CLASSES: Record<MasteryStatus, string> = {
  unmastered: 'tag--unmastered',
  reviewing: 'tag--reviewing',
  mastered: 'tag--mastered',
}

const topWeak = computed(() => props.weakPoints[0] ?? null)
const otherWeak = computed(() => props.weakPoints[1] ?? null)
const startTo = computed(() =>
  topWeak.value
    ? { path: '/questions', query: { tag: topWeak.value.name } }
    : { path: '/questions' },
)
const focusDescription = computed(() =>
  topWeak.value
    ? knowledgePointDescription(topWeak.value.name)
    : '先录入一道错题，建立你的薄弱点画像',
)
const focusTypeLabel = computed(() =>
  props.focusQuestion ? questionTypeLabel(props.focusQuestion.question_type) : '',
)
const focusBlankCount = computed(() => {
  const question = props.focusQuestion
  if (!question || question.question_type !== 'blank') return 0
  return (question.excerpt.match(/_{2,}/g) ?? []).length
})
const focusHint = computed(() => {
  const question = props.focusQuestion
  if (!question) return ''
  if (question.question_type === 'blank') {
    return focusBlankCount.value > 0
      ? `补全题目中的 ${focusBlankCount.value} 处空格`
      : '补全题目中的空格'
  }
  if (question.question_type === 'choice') return '从选项中选择正确答案'
  return '写出完整解答过程'
})

const focusTags = computed(() => props.focusQuestion?.tags.slice(0, 3) ?? [])
const focusTagOverflow = computed(() =>
  Math.max(0, (props.focusQuestion?.tags.length ?? 0) - focusTags.value.length),
)

const arrowFollow = ref(0)
const shooting = ref(false)
const arrowStyle = computed<Record<string, string>>(() => ({
  '--arrow-shift': `${arrowFollow.value}px`,
}))
let shootTimer = 0
const SHOOT_MS = 260

function onQuestionPointerMove(event: PointerEvent): void {
  if (shooting.value) return
  const card = event.currentTarget as HTMLElement
  const rect = card.getBoundingClientRect()
  const ratio = (event.clientX - rect.left) / Math.max(1, rect.width)
  arrowFollow.value = Math.round((ratio - 0.5) * 6)
}

function onQuestionPointerLeave(): void {
  arrowFollow.value = 0
}

function onQuestionClick(event: MouseEvent): void {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const question = props.focusQuestion
  if (!question) return
  event.preventDefault()
  if (shooting.value) return

  if (reduceMotion) {
    void router.push(`/questions/${question.id}`)
    return
  }

  shooting.value = true
  shootTimer = window.setTimeout(() => {
    void router.push(`/questions/${question.id}`)
  }, SHOOT_MS)
}

const trendPoints = computed(() => fillRecentSevenDays(props.stats?.recent_trend ?? []))
const trend = computed(() => summarizeTrend(trendPoints.value))
const showTrend = computed(() => props.stats !== null)

const accuracyTarget = computed(() =>
  trend.value.practiceCount > 0 ? Math.round(trend.value.accuracy * 100) : null,
)
const displayPractice = ref(0)
const displayAccuracy = ref<number | null>(null)
const displayAccuracyText = computed(() =>
  displayAccuracy.value === null ? '—' : `${displayAccuracy.value}%`,
)
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
let countRaf = 0

function animateCounts(): void {
  cancelAnimationFrame(countRaf)
  const toPractice = trend.value.practiceCount
  const toAccuracy = accuracyTarget.value

  if (reduceMotion) {
    displayPractice.value = toPractice
    displayAccuracy.value = toAccuracy
    return
  }

  const fromPractice = displayPractice.value
  const fromAccuracy = displayAccuracy.value ?? 0
  const start = performance.now()
  const duration = 480

  const step = (now: number): void => {
    const progress = Math.min(1, Math.max(0, (now - start) / duration))
    const eased = 1 - Math.pow(1 - progress, 3)
    displayPractice.value = Math.round(fromPractice + (toPractice - fromPractice) * eased)
    displayAccuracy.value =
      toAccuracy === null ? null : Math.round(fromAccuracy + (toAccuracy - fromAccuracy) * eased)

    if (progress < 1) {
      countRaf = requestAnimationFrame(step)
    } else {
      displayPractice.value = toPractice
      displayAccuracy.value = toAccuracy
    }
  }

  countRaf = requestAnimationFrame(step)
}

watch(() => [trend.value.practiceCount, accuracyTarget.value] as const, animateCounts, {
  immediate: true,
})

const CLOCK_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

function formatClock(date: Date): string {
  const parts = CLOCK_FORMATTER.formatToParts(date)
  const pick = (type: string): string => parts.find((part) => part.type === type)?.value ?? ''
  return `${pick('year')}-${pick('month')}-${pick('day')} ${pick('hour')}:${pick('minute')}:${pick('second')}`
}

const now = ref(new Date())
const showMascot = ref(true)
let mascotMedia: MediaQueryList | null = null
const clockText = computed(() => formatClock(now.value))
const clockIso = computed(() => now.value.toISOString())
let clockTimer = 0

function syncMascotVisibility(): void {
  showMascot.value = mascotMedia?.matches ?? true
}

function scheduleClock(): void {
  clockTimer = window.setTimeout(
    () => {
      now.value = new Date()
      scheduleClock()
    },
    1000 - (Date.now() % 1000),
  )
}

onMounted(() => {
  mascotMedia = window.matchMedia('(min-width: 900px)')
  syncMascotVisibility()
  mascotMedia.addEventListener('change', syncMascotVisibility)
  now.value = new Date()
  scheduleClock()
})

onBeforeUnmount(() => {
  mascotMedia?.removeEventListener('change', syncMascotVisibility)
  cancelAnimationFrame(countRaf)
  window.clearTimeout(clockTimer)
  window.clearTimeout(shootTimer)
})
</script>

<template>
  <section class="workbench" aria-labelledby="home-workbench-title">
    <header class="workbench__head">
      <div class="workbench__mascot" aria-hidden="true">
        <div class="workbench__mascot-art">
          <HomeMascot v-if="showMascot" />
        </div>
      </div>
      <div class="workbench__headline">
        <span class="workbench__kicker">
          <span>学习概览</span>
          <span class="workbench__kicker-sep" aria-hidden="true">·</span>
          <span class="workbench__kicker-en">Learning Overview</span>
        </span>
        <h1 id="home-workbench-title">学习首页</h1>
      </div>
      <div class="workbench__head-side">
        <time class="workbench__clock" :datetime="clockIso">{{ clockText }}</time>
        <button
          class="btn btn--outline workbench__refresh"
          type="button"
          :disabled="refreshing"
          :aria-busy="refreshing"
          @click="emit('refresh')"
        >
          <IconRefresh aria-hidden="true" />
          {{ refreshing ? '刷新中…' : '刷新' }}
        </button>
      </div>
    </header>

    <p v-if="statsErrorText" class="workbench__notice" role="status">
      <span>{{ statsErrorText }}</span>
      <button class="btn btn--quiet btn--sm" type="button" @click="emit('refresh')">重试</button>
    </p>

    <div class="workbench__body">
      <section class="workbench__focus">
        <span class="workbench__section-label">
          <span class="workbench__section-index">01</span>学习知识点
        </span>
        <h2>{{ topWeak?.name ?? '错题本' }}</h2>
        <p class="workbench__focus-desc">{{ focusDescription }}</p>
        <RouterLink class="btn btn--primary workbench__cta" :to="startTo">
          {{ topWeak ? '开始复习' : '去错题本' }} <span aria-hidden="true">→</span>
        </RouterLink>
        <div v-if="otherWeak" class="workbench__also">
          <span class="workbench__section-label">
            <span class="workbench__section-index">02</span>其他薄弱点
          </span>
          <RouterLink
            class="workbench__also-item"
            :to="{ path: '/questions', query: { tag: otherWeak.name } }"
          >
            <span class="workbench__also-copy">
              <span class="workbench__also-name">{{ otherWeak.name }}</span>
              <span class="workbench__also-desc">{{
                knowledgePointDescription(otherWeak.name)
              }}</span>
            </span>
            <span class="workbench__also-arrow" aria-hidden="true">→</span>
          </RouterLink>
        </div>
        <div v-else class="workbench__also">
          <span class="workbench__section-label">
            <span class="workbench__section-index">02</span>其他薄弱点
          </span>
          <p class="workbench__muted">暂无其他薄弱点</p>
        </div>
      </section>

      <section class="workbench__right">
        <div class="workbench__trend">
          <div class="workbench__trend-head">
            <span class="workbench__section-label">
              <span class="workbench__section-index">03</span>近七天学习 / 练习曲线
            </span>
            <span class="workbench__sum"
              ><b>{{ displayPractice }}</b> 次</span
            >
          </div>
          <HomePulseChart v-if="showTrend" :points="trendPoints" />
          <p v-else class="workbench__muted">统计暂不可用</p>
        </div>

        <div class="workbench__accuracy">
          <div>
            <span class="workbench__label">近七天正确率</span>
            <span class="workbench__hint">答对 {{ trend.correctCount }} 次</span>
          </div>
          <b>{{ displayAccuracyText }}</b>
        </div>
      </section>
    </div>

    <section class="workbench__recent">
      <span class="workbench__section-label">
        <span class="workbench__section-index">04</span>最近聚焦题目
      </span>
      <a
        v-if="focusQuestion"
        class="workbench__question"
        :href="`/questions/${focusQuestion.id}`"
        :aria-label="`查看错题：${focusQuestion.excerpt}`"
        @click="onQuestionClick"
        @pointermove="onQuestionPointerMove"
        @pointerleave="onQuestionPointerLeave"
      >
        <div class="workbench__question-top">
          <span class="workbench__question-subject">{{ focusQuestion.subject }}</span>
          <span class="workbench__question-type">
            <svg
              v-if="focusQuestion.question_type === 'choice'"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <circle cx="6" cy="7" r="1.2" />
              <circle cx="6" cy="12" r="1.2" />
              <circle cx="6" cy="17" r="1.2" />
              <path d="M10 7h9M10 12h9M10 17h9" />
            </svg>
            <svg
              v-else-if="focusQuestion.question_type === 'blank'"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M4 15h16" stroke-dasharray="2.5 3" />
              <path d="M8 9h8" />
            </svg>
            <svg
              v-else
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M5 4h9l5 5v11H5z" />
              <path d="M14 4v5h5" />
              <path d="M8 13h8M8 16h6" />
            </svg>
            {{ focusTypeLabel }}
          </span>
          <span class="tag" :class="MASTERY_TAG_CLASSES[focusQuestion.mastery_status]">
            <span class="dot" aria-hidden="true" />
            {{ masteryStatusLabel(focusQuestion.mastery_status) }}
          </span>
          <time class="workbench__question-time" :datetime="focusQuestion.created_at">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="8.5" />
              <path d="M12 7.5V12l3 2" />
            </svg>
            {{ formatStatsTime(focusQuestion.created_at) }}
          </time>
        </div>
        <div class="workbench__question-body">
          <div class="workbench__question-main">
            <div class="workbench__question-excerpt">
              <MarkdownRenderer :content="focusQuestion.excerpt" compact />
            </div>
            <div class="workbench__question-foot">
              <span class="workbench__question-hint">{{ focusHint }}</span>
            </div>
          </div>
          <div class="workbench__question-meta">
            <div class="workbench__meta-row">
              <span class="workbench__meta-label">章节</span>
              <span class="workbench__meta-value">{{ focusQuestion.chapter || '未归类' }}</span>
            </div>
            <div class="workbench__meta-row">
              <span class="workbench__meta-label">知识点</span>
              <span class="workbench__meta-tags">
                <span v-for="tag in focusTags" :key="tag.id" class="workbench__meta-tag">{{
                  tag.name
                }}</span>
                <span v-if="focusTagOverflow" class="workbench__meta-more"
                  >+{{ focusTagOverflow }}</span
                >
                <span v-if="!focusTags.length" class="workbench__meta-value">暂无</span>
              </span>
            </div>
          </div>
          <span
            class="workbench__question-go"
            :class="{ 'is-shooting': shooting }"
            :style="arrowStyle"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="m9 5 7 7-7 7" />
            </svg>
          </span>
        </div>
      </a>
      <p v-else-if="questionErrorText" class="workbench__muted">
        最近题目暂不可用：{{ questionErrorText }}
      </p>
      <p v-else class="workbench__muted">
        还没有错题，先 <RouterLink to="/questions/new">录入一道错题</RouterLink>。
      </p>
    </section>
  </section>
</template>

<style scoped>
.workbench {
  display: flex;
  flex-direction: column;
  padding: var(--space-7);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
}

.workbench__head {
  position: relative;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-6);
  flex-wrap: wrap;
}

.workbench__mascot {
  position: absolute;
  left: 74%;
  bottom: calc(-1 * var(--space-6));
  z-index: 0;
  width: 210px;
  height: 124px;
  overflow: hidden;
  transform: translateX(-50%);
  pointer-events: none;
  -webkit-mask-image: linear-gradient(to bottom, #000 0%, #000 calc(100% - 18px), transparent 100%);
  mask-image: linear-gradient(to bottom, #000 0%, #000 calc(100% - 18px), transparent 100%);
}

.workbench__mascot-art {
  position: absolute;
  top: 0;
  left: 50%;
  z-index: 1;
  width: 180px;
  transform: translateX(-50%);
  pointer-events: auto;
}

.workbench__head::after {
  content: '';
  position: absolute;
  left: 74%;
  bottom: calc(-1 * var(--space-6));
  z-index: 0;
  width: 300px;
  height: 20px;
  transform: translate(-50%, 50%);
  background: radial-gradient(ellipse at center, var(--color-overlay), transparent 70%);
  opacity: 0.3;
  filter: blur(4px);
  pointer-events: none;
}

.workbench__headline,
.workbench__head-side {
  position: relative;
  z-index: 1;
}

.workbench__kicker {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.workbench__kicker-sep {
  color: var(--color-border-strong);
  font-weight: 400;
}

.workbench__kicker-en {
  color: var(--color-text-3);
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.workbench__headline h1 {
  margin: 6px 0 0;
  color: var(--color-text-1);
  font-size: var(--text-3xl);
  line-height: var(--text-3xl-leading);
  font-weight: 700;
  letter-spacing: -0.02em;
}

.workbench__head-side {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--space-2);
}

.workbench__clock {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 18px;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.01em;
}

.workbench__refresh:disabled :deep(svg) {
  animation: workbench-spin 0.9s linear infinite;
}

@keyframes workbench-spin {
  to {
    transform: rotate(360deg);
  }
}

.workbench__notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  flex-wrap: wrap;
  margin: var(--space-3) 0 0;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-warning-border);
  border-radius: var(--radius-md);
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.workbench__body {
  display: grid;
  grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
  margin-top: var(--space-6);
  border-top: 1px solid var(--color-border);
}

.workbench__focus {
  padding: var(--space-6) var(--space-7) var(--space-6) 0;
  border-right: 1px solid var(--color-border);
}

.workbench__right {
  padding: var(--space-6) 0 var(--space-6) var(--space-7);
}

.workbench__label {
  display: block;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.workbench__section-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.workbench__section-index {
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 18px;
  font-weight: 700;
  letter-spacing: 0;
}

.workbench__focus h2 {
  margin: var(--space-2) 0 0;
  color: var(--color-text-1);
  font-size: var(--text-2xl);
  line-height: var(--text-2xl-leading);
  font-weight: 700;
  letter-spacing: -0.01em;
}

.workbench__focus-desc {
  margin: 6px 0 0;
  color: var(--color-text-2);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.workbench__cta {
  margin-top: var(--space-6);
  min-height: 40px;
  padding: 0 var(--space-5);
}

.workbench__cta span {
  transition: transform 0.16s ease;
}

.workbench__cta:hover span {
  transform: translateX(2px);
}

.workbench__also {
  margin-top: var(--space-5);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-border);
}

.workbench__also-item {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-top: 4px;
  padding: 6px 0 0;
  color: inherit;
  transition: color 0.15s ease;
}

.workbench__also-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.workbench__also-name {
  color: var(--color-text-1);
  font-size: var(--text-sm);
  line-height: 20px;
  font-weight: 600;
}

.workbench__also-desc {
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.workbench__also-arrow {
  margin-left: auto;
  color: var(--color-text-3);
  transition:
    transform 0.16s ease,
    color 0.15s ease;
}

.workbench__also-item:hover .workbench__also-name,
.workbench__also-item:hover .workbench__also-desc,
.workbench__also-item:hover .workbench__also-arrow {
  color: var(--color-primary);
}

.workbench__also-item:hover .workbench__also-arrow {
  transform: translateX(2px);
}

.workbench__trend-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-4);
}

.workbench__sum {
  color: var(--color-text-3);
  font-size: var(--text-sm);
  line-height: 20px;
}

.workbench__sum b {
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: var(--text-lg);
  font-weight: 700;
}

.workbench__accuracy {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-3);
  margin-top: var(--space-5);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-border);
}

.workbench__hint {
  display: block;
  margin-top: 2px;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.workbench__accuracy b {
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: var(--text-2xl);
  line-height: var(--text-2xl-leading);
  font-weight: 700;
}

.workbench__muted {
  margin: var(--space-3) 0 0;
  color: var(--color-text-3);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.workbench__muted a {
  color: var(--color-primary);
  text-decoration: none;
}

.workbench__recent {
  padding-top: var(--space-5);
  border-top: 1px solid var(--color-border);
}

.workbench__question {
  position: relative;
  display: block;
  margin-top: var(--space-2);
  padding: var(--space-4) var(--space-5);
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  color: inherit;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease;
}

.workbench__question::before {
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

.workbench__question:hover::before,
.workbench__question:focus-visible::before {
  transform: scaleY(1);
}

.workbench__question:hover {
  border-color: var(--color-border-strong);
  background: var(--color-surface-hover);
  color: inherit;
}

.workbench__question:focus-visible {
  outline-offset: -3px;
}

.workbench__question-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.workbench__question-subject {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 18px;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.workbench__question-subject::before {
  content: '';
  width: 2px;
  height: 12px;
  border-radius: 1px;
  background: var(--color-primary);
}

.workbench__question-type {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 18px;
  font-weight: 500;
  white-space: nowrap;
}

.workbench__question-type svg {
  width: 12px;
  height: 12px;
}

.workbench__question-top .tag {
  margin-left: auto;
}

.workbench__question-time {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 18px;
  font-variant-numeric: tabular-nums;
}

.workbench__question-time svg {
  width: 12px;
  height: 12px;
  opacity: 0.8;
}

.workbench__question-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(190px, 260px) 48px;
  align-items: center;
  gap: var(--space-5);
  margin-top: 8px;
}

.workbench__question-main {
  min-width: 0;
}

.workbench__question-meta {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  padding-left: var(--space-5);
  border-left: 1px solid var(--color-border);
}

.workbench__meta-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.workbench__meta-label {
  flex: none;
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 18px;
  letter-spacing: 0.04em;
}

.workbench__meta-value {
  overflow: hidden;
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 18px;
  font-weight: 500;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.workbench__meta-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  min-width: 0;
}

.workbench__meta-tag {
  padding: 0 6px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 17px;
  white-space: nowrap;
}

.workbench__meta-more {
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 19px;
}

.workbench__question-excerpt {
  margin-top: 0;
  color: var(--color-text-1);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  overflow: hidden;
}

.workbench__question-excerpt :deep(.markdown-renderer) {
  color: var(--color-text-1);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.workbench__question-excerpt :deep(p) {
  display: -webkit-box;
  overflow: hidden;
  text-wrap: pretty;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.workbench__question-excerpt :deep(.katex-display) {
  display: inline;
  margin: 0;
}

.workbench__question-foot {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-top: 10px;
}

.workbench__question-hint {
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.workbench__question-go {
  position: relative;
  display: inline-grid;
  flex: none;
  align-self: center;
  justify-self: end;
  width: 48px;
  height: 48px;
  margin: 0;
  place-items: center;
  overflow: hidden;
  border: 0;
  border-radius: 50%;
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
  transform: translateX(var(--arrow-shift, 0px));
  transition:
    background-color 0.16s ease,
    color 0.16s ease,
    transform 0.12s ease-out;
}

.workbench__question-go svg {
  position: relative;
  z-index: 1;
  width: 30px;
  height: 30px;
}

.workbench__question-go svg path {
  transition: stroke-width 0.16s ease;
}

.workbench__question:hover .workbench__question-go,
.workbench__question:focus-visible .workbench__question-go,
.workbench__question-go.is-shooting {
  background: var(--color-primary);
  color: var(--color-on-primary);
}

.workbench__question:hover .workbench__question-go svg path,
.workbench__question:focus-visible .workbench__question-go svg path {
  stroke-width: 2;
}

.workbench__question-go.is-shooting svg {
  animation: question-arrow-in 260ms cubic-bezier(0.5, 0, 1, 1) forwards;
}

@keyframes question-arrow-in {
  0% {
    transform: translateX(0);
    opacity: 1;
  }

  80% {
    opacity: 1;
  }

  100% {
    transform: translateX(18px);
    opacity: 0;
  }
}

.workbench__focus,
.workbench__right,
.workbench__recent {
  animation: workbench-rise 0.24s ease-out both;
}

.workbench__right {
  animation-delay: 0.06s;
}

.workbench__recent {
  animation-delay: 0.12s;
}

@keyframes workbench-rise {
  from {
    opacity: 0;
    transform: translateY(3px);
  }

  to {
    opacity: 1;
    transform: none;
  }
}

@media (max-width: 900px) {
  .workbench__mascot,
  .workbench__head::after {
    display: none;
  }
}

@media (max-width: 767px) {
  .workbench {
    padding: var(--space-5);
  }

  .workbench__head-side {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    width: 100%;
  }

  .workbench__headline h1 {
    font-size: var(--text-2xl);
    line-height: var(--text-2xl-leading);
  }

  .workbench__body {
    grid-template-columns: minmax(0, 1fr);
    margin-top: var(--space-5);
  }

  .workbench__focus {
    padding: var(--space-5) 0;
    border-right: 0;
    border-bottom: 1px solid var(--color-border);
  }

  .workbench__right {
    padding: var(--space-5) 0;
  }

  .workbench__cta {
    width: 100%;
  }

  .workbench__question {
    padding: var(--space-3) var(--space-4);
  }

  .workbench__question-top .tag {
    margin-left: 0;
  }

  .workbench__question-body {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .workbench__question-meta {
    padding: 10px 0 0;
    border-top: 1px solid var(--color-border);
    border-left: 0;
  }

  .workbench__question-go {
    align-self: flex-end;
  }
}

@media (prefers-reduced-motion: reduce) {
  .workbench__refresh:disabled :deep(svg) {
    animation: none;
  }
}
</style>
