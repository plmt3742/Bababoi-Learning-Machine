<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import EmptyState from '../components/common/EmptyState.vue'
import ErrorState from '../components/common/ErrorState.vue'
import SectionHead from '../components/common/SectionHead.vue'
import HomePulseChart from '../components/home/HomePulseChart.vue'
import StatInsightHero from '../components/stats/StatInsightHero.vue'
import StatsSkeleton from '../components/stats/StatsSkeleton.vue'
import WeakPointList from '../components/stats/WeakPointList.vue'
import { getStatsOverview } from '../api/stats'
import { getDuePractice } from '../api/practice'
import { normalizeApiError } from '../api/errors'
import type { StatsOverview } from '../api/types'
import { fillRecentSevenDays, formatAccuracy, formatStatsTime, formatTrendDay, summarizeTrend } from '../utils/stats'
import { formatPracticeDuration } from '../utils/practice'

const router = useRouter()

const overview = ref<StatsOverview | null>(null)
const loading = ref(true)
const refreshing = ref(false)
const errorMessage = ref('')
const errorCode = ref('')

const dueTotal = ref(0)
const dueLoading = ref(true)
const dueRefreshing = ref(false)
const dueError = ref('')

let requestToken = 0
let dueToken = 0

const trendPoints = computed(() => fillRecentSevenDays(overview.value?.recent_trend ?? []))
const week = computed(() => summarizeTrend(trendPoints.value))

const hasAnyData = computed(() => {
  const stats = overview.value
  if (!stats) return false

  return (
    stats.total_questions > 0 ||
    stats.total_generated_questions > 0 ||
    stats.total_practice_records > 0
  )
})

const trendRange = computed(() => {
  const points = trendPoints.value
  if (points.length === 0) return ''

  return `${formatTrendDay(points[0].date)} — ${formatTrendDay(points[points.length - 1].date)}`
})

const updatedText = computed(() =>
  overview.value ? formatStatsTime(overview.value.updated_at) : '',
)

const durationSummary = computed(() => {
  const stats = overview.value
  if (!stats) return ''

  const parts: string[] = []
  if (stats.total_duration_seconds !== undefined) {
    parts.push(`累计练习 ${formatPracticeDuration(stats.total_duration_seconds)}`)
  }
  if (stats.average_duration_seconds !== undefined) {
    parts.push(`平均每题 ${formatPracticeDuration(stats.average_duration_seconds)}`)
  }
  return parts.join(' · ')
})

async function loadStats(mode: 'initial' | 'refresh'): Promise<void> {
  const token = ++requestToken
  errorMessage.value = ''
  errorCode.value = ''

  if (mode === 'initial') loading.value = true
  else refreshing.value = true

  try {
    const result = await getStatsOverview()
    if (token !== requestToken) return
    overview.value = result
  } catch (cause) {
    if (token !== requestToken) return

    const apiError = normalizeApiError(cause)
    errorMessage.value = apiError.message
    errorCode.value = apiError.code
  } finally {
    if (token === requestToken) {
      loading.value = false
      refreshing.value = false
    }
  }
}

async function loadDueTotal(mode: 'initial' | 'refresh'): Promise<void> {
  const token = ++dueToken
  dueError.value = ''

  if (mode === 'initial') dueLoading.value = true
  else dueRefreshing.value = true

  try {
    const result = await getDuePractice({ limit: 1 })
    if (token !== dueToken) return
    dueTotal.value = result.total
  } catch (cause) {
    if (token !== dueToken) return
    dueError.value = normalizeApiError(cause).message
  } finally {
    if (token === dueToken) {
      dueLoading.value = false
      dueRefreshing.value = false
    }
  }
}

const busy = computed(() => loading.value || refreshing.value || dueRefreshing.value)

function handleRefresh(): void {
  if (busy.value) return
  void loadStats('refresh')
  void loadDueTotal('refresh')
}

function retry(): void {
  void loadStats('initial')
  void loadDueTotal('initial')
}

function goCreate(): void {
  void router.push('/questions/new')
}

onMounted(() => {
  void loadStats('initial')
  void loadDueTotal('initial')
})

onBeforeUnmount(() => {
  requestToken += 1
  dueToken += 1
})
</script>

<template>
  <div class="page">
    <StatsSkeleton v-if="loading" />

    <ErrorState
      v-else-if="errorMessage && !overview"
      title="统计数据加载失败"
      :message="errorMessage"
      :code="errorCode"
      @retry="retry"
    />

    <EmptyState
      v-else-if="!hasAnyData"
      title="还没有学习数据"
      description="录入第一道错题并完成练习后，这里会展示错题规模、正确率、薄弱知识点与近 7 天趋势。"
      action-label="去录入错题"
      @action="goCreate"
    />

    <template v-else-if="overview">
      <StatInsightHero
        :overview="overview"
        :due-total="dueTotal"
        :due-loading="dueLoading"
        :due-error="Boolean(dueError)"
        :updated-text="updatedText"
        :refreshing="busy"
        @refresh="handleRefresh"
      />

      <div v-if="errorMessage" class="stats-alert" role="alert">
        <span>统计刷新失败：{{ errorMessage }}</span>
        <button class="btn btn--danger btn--sm" type="button" @click="handleRefresh">重试</button>
      </div>

      <div class="stats-sections">
        <section class="block" aria-labelledby="stats-weak-title">
          <SectionHead
            index="01"
            title="薄弱知识点"
            title-id="stats-weak-title"
            meta="按错误次数 · TOP 5"
            action-label="去错题本 →"
            action-to="/questions"
          />
          <WeakPointList :points="overview.weak_knowledge_points" />
        </section>

        <RouterLink
          v-if="!dueLoading && !dueError && dueTotal > 0"
          class="next-step"
          :to="{ path: '/practice', query: { start: 'due' } }"
        >
          <span class="next-step__label">下一步</span>
          <span class="next-step__body">
            <b>今天有 {{ dueTotal }} 道待复习</b>
            <span>先练 6 道 · 约 10 分钟</span>
          </span>
          <span class="next-step__go">去练习 →</span>
        </RouterLink>

        <div v-else-if="dueLoading" class="next-step next-step--muted">
          <span class="next-step__label">下一步</span>
          <span class="next-step__body"><b>正在整理今日复习队列…</b></span>
        </div>

        <div v-else-if="dueError" class="next-step next-step--muted" role="alert">
          <span class="next-step__label">下一步</span>
          <span class="next-step__body">
            <b>复习队列暂不可用</b>
            <span>{{ dueError }}</span>
          </span>
          <button class="btn btn--quiet btn--sm" type="button" @click="loadDueTotal('initial')">
            重试
          </button>
        </div>

        <RouterLink v-else class="next-step next-step--muted" to="/questions">
          <span class="next-step__label">下一步</span>
          <span class="next-step__body">
            <b>今天没有待复习题目</b>
            <span>去错题本挑一道，练完会重新进入队列。</span>
          </span>
          <span class="next-step__go">去错题本 →</span>
        </RouterLink>
      </div>

      <section class="block" aria-labelledby="stats-trend-title">
        <SectionHead
          index="02"
          title="近 7 天练习趋势"
          title-id="stats-trend-title"
          :meta="`${trendRange} · ${week.practiceCount} 次 · ${formatAccuracy(week.accuracy, week.practiceCount)}`"
        />
        <div class="paper trend-paper">
          <HomePulseChart :points="trendPoints" />
        </div>
      </section>

      <footer class="stats-foot">
        <p>
          正确率按全部练习记录计算；薄弱知识点按错误次数排序，至少包含 1 次练习。
          <template v-if="durationSummary"> {{ durationSummary }}。</template>
        </p>
        <p v-if="updatedText" class="stats-foot__updated">
          更新于
          <time :datetime="overview.updated_at">{{ updatedText }}</time>
        </p>
      </footer>
    </template>
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.stats-alert {
  animation: calm-pop-in 0.22s ease both;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-4);
  border: 1px solid var(--color-danger-border);
  border-radius: var(--radius-md);
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.stats-sections {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.block {
  min-width: 0;
}

.next-step {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
  padding: 14px 20px;
  overflow: hidden;
  border: 1px solid var(--color-primary-border);
  border-radius: var(--radius-lg);
  background: var(--color-primary-softer);
  color: inherit;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease;
}

.next-step:hover {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: inherit;
}

.next-step__label {
  flex: none;
  color: var(--color-primary-active);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 18px;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.next-step__body {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 1px;
}

.next-step__body b {
  color: var(--color-text-1);
  font-size: 14px;
  line-height: 21px;
  font-weight: 600;
}

.next-step__body span {
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.next-step__go {
  flex: none;
  margin-left: auto;
  color: var(--color-primary-active);
  font-size: 12px;
  line-height: 20px;
  font-weight: 600;
  white-space: nowrap;
}

.next-step--muted {
  border-color: var(--color-border);
  background: var(--color-surface-subtle);
}

.next-step--muted:hover {
  border-color: var(--color-border-strong);
  background: var(--color-surface-subtle);
}

.trend-paper {
  padding: var(--space-5) var(--space-6) var(--space-6);
}

.stats-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-1) var(--space-4);
  padding-top: var(--space-1);
  color: var(--color-text-3);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.stats-foot p {
  text-wrap: pretty;
}

.stats-foot time {
  font-family: var(--font-mono);
}

@media (max-width: 1023px) {
  .stats-sections {
    gap: var(--space-4);
  }
}

@media (max-width: 767px) {
  .page {
    gap: var(--space-3);
  }

  .stats-sections {
    gap: var(--space-3);
  }

  .trend-paper {
    padding: var(--space-4);
  }

  .next-step {
    align-items: flex-start;
    flex-wrap: wrap;
    padding: 13px 16px;
  }

  .next-step__go {
    width: 100%;
    margin-left: 0;
  }
}
</style>
