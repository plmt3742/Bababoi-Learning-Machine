<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { IconRefresh } from '@arco-design/web-vue/es/icon'
import type { StatsOverview } from '../../api/types'
import { formatAccuracy } from '../../utils/stats'

const props = defineProps<{
  overview: StatsOverview
  dueTotal: number
  dueLoading: boolean
  dueError: boolean
  updatedText: string
  refreshing: boolean
}>()

const emit = defineEmits<{ refresh: [] }>()

const totalQuestions = computed(
  () =>
    props.overview.mastered_count +
    props.overview.reviewing_count +
    props.overview.unmastered_count,
)
const masteryRate = computed(() =>
  totalQuestions.value > 0
    ? Math.round((props.overview.mastered_count / totalQuestions.value) * 100)
    : 0,
)
const segments = computed(() => {
  const total = totalQuestions.value
  const share = (value: number): string =>
    total > 0 ? `${Math.max(0, Math.min(100, (value / total) * 100))}%` : '0%'
  return {
    mastered: share(props.overview.mastered_count),
    reviewing: share(props.overview.reviewing_count),
    unmastered: share(props.overview.unmastered_count),
  }
})
const weakNames = computed(() =>
  props.overview.weak_knowledge_points
    .slice(0, 3)
    .map((point) => point.name)
    .join('、'),
)
const accuracyText = computed(() =>
  formatAccuracy(props.overview.accuracy, props.overview.total_practice_records),
)
const dueText = computed(() => {
  if (props.dueError) return '去练习 →'
  if (props.dueTotal > 0) return `去练习今日 ${props.dueTotal} 道 →`
  return '去错题本挑一道 →'
})
const dueTo = computed(() => {
  if (props.dueError) return { path: '/practice' }
  if (props.dueTotal > 0) return { path: '/practice', query: { start: 'due' } }
  return { path: '/questions' }
})
</script>

<template>
  <section class="insight" aria-labelledby="stats-title">
    <div class="insight__main">
      <div class="insight__top">
        <p class="insight__kicker">
          <span class="insight__kicker-mark" aria-hidden="true"></span>
          <span>复习洞察</span>
          <span class="insight__kicker-sep" aria-hidden="true">·</span>
          <span class="insight__kicker-en">Study Insights</span>
        </p>
        <div class="insight__tools">
          <span class="insight__stamp">
            更新于
            <time :datetime="overview.updated_at">{{ updatedText }}</time>
          </span>
          <button
            class="btn btn--outline btn--sm insight__refresh"
            type="button"
            :disabled="refreshing"
            :aria-busy="refreshing"
            @click="emit('refresh')"
          >
            <IconRefresh aria-hidden="true" />
            {{ refreshing ? '刷新中…' : '刷新' }}
          </button>
        </div>
      </div>

      <h1 id="stats-title">学习统计</h1>
      <p class="insight__desc">看清错题规模、掌握度与练习趋势。</p>

      <p v-if="weakNames" class="insight__diagnosis">
        <span class="insight__diagnosis-mark" aria-hidden="true"></span>
        <span>
          <b>{{ overview.unmastered_count }} 道未掌握</b>，错误最集中在「{{ weakNames }}」。
        </span>
      </p>

      <div class="insight__actions">
        <button
          v-if="dueLoading"
          class="btn btn--outline"
          type="button"
          disabled
        >
          正在整理今日复习队列…
        </button>
        <RouterLink v-else class="btn btn--outline" :to="dueTo">{{ dueText }}</RouterLink>
        <RouterLink class="btn btn--ghost" to="/questions">查看错题本 →</RouterLink>
      </div>
    </div>

    <aside class="insight__panel" aria-label="掌握度摘要（练习自评）">
      <div class="insight__panel-head">
        <span>掌握度（自评）</span>
        <span>MASTERY</span>
      </div>

      <div class="insight__mastery">
        <b>{{ masteryRate }}%</b>
        <span>掌握率</span>
      </div>
      <p class="insight__mastery-note">
        {{ overview.mastered_count }} 道已掌握 · {{ overview.unmastered_count }} 道未掌握
      </p>

      <span class="insight__bar" aria-hidden="true">
        <i
          v-if="overview.mastered_count > 0"
          class="is-mastered"
          :style="{ width: segments.mastered }"
        />
        <i
          v-if="overview.reviewing_count > 0"
          class="is-reviewing"
          :style="{ width: segments.reviewing }"
        />
        <i
          v-if="overview.unmastered_count > 0"
          class="is-unmastered"
          :style="{ width: segments.unmastered }"
        />
      </span>
      <ul class="insight__legend">
        <li><i class="is-mastered" aria-hidden="true" />已掌握 {{ overview.mastered_count }}</li>
        <li><i class="is-reviewing" aria-hidden="true" />复习中 {{ overview.reviewing_count }}</li>
        <li><i class="is-unmastered" aria-hidden="true" />未掌握 {{ overview.unmastered_count }}</li>
      </ul>

      <dl class="insight__facts">
        <div>
          <dt>正确率</dt>
          <dd>{{ accuracyText }}</dd>
        </div>
        <div>
          <dt>练习</dt>
          <dd>{{ overview.total_practice_records }}<small>次</small></dd>
        </div>
        <div>
          <dt>错题</dt>
          <dd>{{ overview.total_questions }}<small>道</small></dd>
        </div>
      </dl>
    </aside>
  </section>
</template>

<style scoped>
.insight {
  display: grid;
  grid-template-columns: minmax(0, 1.32fr) minmax(300px, 0.68fr);
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  animation: calm-rise-in 0.34s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.insight__main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 24px 30px 26px;
}

.insight__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.insight__kicker {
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

.insight__kicker-mark {
  width: 6px;
  height: 6px;
  flex: none;
  background: var(--color-primary);
}

.insight__kicker-sep {
  color: var(--color-border-strong);
  font-weight: 400;
}

.insight__kicker-en {
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.insight__tools {
  display: flex;
  align-items: center;
  gap: 14px;
}

.insight__stamp {
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 18px;
}

.insight__stamp time {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.insight__refresh:disabled :deep(svg) {
  animation: insight-spin 0.9s linear infinite;
}

@keyframes insight-spin {
  to {
    transform: rotate(360deg);
  }
}

.insight h1 {
  margin: 16px 0 0;
  color: var(--color-text-1);
  font-size: 40px;
  line-height: 1.12;
  font-weight: 700;
  letter-spacing: -0.025em;
}

.insight__desc {
  max-width: 560px;
  margin-top: 6px;
  color: var(--color-text-2);
  font-size: 15px;
  line-height: 24px;
  text-wrap: pretty;
}

.insight__diagnosis {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  max-width: 560px;
  margin-top: 16px;
  padding: 10px 12px;
  border-left: 2px solid var(--color-primary);
  background: var(--color-primary-softer);
  color: var(--color-text-2);
  font-size: 13px;
  line-height: 20px;
}

.insight__diagnosis-mark {
  width: 6px;
  height: 6px;
  flex: none;
  margin-top: 7px;
  border-radius: 50%;
  background: var(--color-primary);
}

.insight__diagnosis b {
  color: var(--color-text-1);
  font-weight: 650;
}

.insight__actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: 18px;
}

.insight__panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 20px 24px;
  border-left: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
}

.insight__panel-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 16px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.insight__panel-head span:last-child {
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.12em;
}

.insight__mastery {
  display: flex;
  align-items: baseline;
  gap: 7px;
  margin-top: 12px;
}

.insight__mastery b {
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: 46px;
  line-height: 1;
  font-weight: 700;
  letter-spacing: -0.04em;
  font-variant-numeric: tabular-nums;
}

.insight__mastery span {
  color: var(--color-text-3);
  font-size: 12px;
}

.insight__mastery-note {
  margin-top: 7px;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.insight__bar {
  display: flex;
  width: 100%;
  height: 6px;
  margin-top: 16px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--color-page-deep);
}

.insight__bar i {
  display: block;
  height: 100%;
}

.insight__bar .is-mastered,
.insight__legend .is-mastered {
  background: var(--color-success);
}

.insight__bar .is-reviewing,
.insight__legend .is-reviewing {
  background: var(--color-warning);
}

.insight__bar .is-unmastered,
.insight__legend .is-unmastered {
  background: var(--color-danger);
}

.insight__legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 18px;
}

.insight__legend li {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.insight__legend i {
  width: 6px;
  height: 6px;
  border-radius: 1px;
}

.insight__facts {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0;
  margin: auto 0 0;
  padding-top: 16px;
  border-top: 1px solid var(--color-border);
}

.insight__facts > div {
  min-width: 0;
  padding: 0 10px;
}

.insight__facts > div:first-child {
  padding-left: 0;
}

.insight__facts > div + div {
  border-left: 1px solid var(--color-border);
}

.insight__facts dt {
  color: var(--color-text-3);
  font-size: 10px;
  line-height: 16px;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.insight__facts dd {
  margin: 2px 0 0;
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: 20px;
  line-height: 26px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

.insight__facts small {
  margin-left: 3px;
  color: var(--color-text-3);
  font-family: var(--font-sans);
  font-size: 10px;
  font-weight: 400;
}

@media (max-width: 1023px) {
  .insight {
    grid-template-columns: minmax(0, 1fr);
  }

  .insight__panel {
    border-top: 1px solid var(--color-border);
    border-left: 0;
  }

  .insight__facts {
    margin-top: 16px;
  }
}

@media (max-width: 767px) {
  .insight__main {
    padding: 20px 18px 22px;
  }

  .insight h1 {
    margin-top: 12px;
    font-size: 30px;
  }

  .insight__desc {
    font-size: 14px;
    line-height: 22px;
  }

  .insight__stamp {
    display: none;
  }

  .insight__panel {
    padding: 18px;
  }

  .insight__mastery b {
    font-size: 38px;
  }

  .insight__actions {
    margin-top: 14px;
  }

  .insight__actions .btn {
    width: 100%;
  }
}
</style>
