<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { IconRefresh } from '@arco-design/web-vue/es/icon'
import type { PracticeDueItem } from '../../api/types'
import HomeMascot from '../home/HomeMascot.vue'

const props = defineProps<{
  dueTotal: number
  dueRoundCount: number
  dueItems: PracticeDueItem[]
  dueLoading: boolean
  dueError: boolean
  refreshing: boolean
}>()

const emit = defineEmits<{ start: []; refresh: [] }>()

const subjects = computed(() => {
  const counts = new Map<string, number>()
  for (const item of props.dueItems) {
    counts.set(item.parent.subject, (counts.get(item.parent.subject) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 4)
})

const lead = computed(() => {
  if (props.dueLoading) return '正在整理今日复习队列…'
  if (props.dueError) return '复习队列暂不可用，可以先从错题本挑一道。'
  if (props.dueTotal > 0) return `今天有 ${props.dueTotal} 道待复习。`
  return '今天没有待复习题目，可以从错题本挑一道开始。'
})

const canStart = computed(() => !props.dueLoading && !props.dueError && props.dueItems.length > 0)

const subjectScopeText = computed(() =>
  props.dueTotal > props.dueItems.length ? '学科计数按队首 20 道' : '按掌握度与上次练习排序',
)
</script>

<template>
  <section class="launch" aria-labelledby="practice-title">
    <div class="launch__main">
      <div class="launch__top">
        <p class="launch__kicker">
          <span class="launch__kicker-mark" aria-hidden="true"></span>
          <span>今日训练</span>
          <span class="launch__kicker-sep" aria-hidden="true">·</span>
          <span class="launch__kicker-en">Practice Lab</span>
        </p>
        <button
          class="btn btn--outline btn--sm launch__refresh"
          type="button"
          :disabled="refreshing"
          :aria-busy="refreshing"
          @click="emit('refresh')"
        >
          <IconRefresh aria-hidden="true" />
          {{ refreshing ? '刷新中…' : '刷新' }}
        </button>
      </div>

      <h1 id="practice-title">练习</h1>
      <p class="launch__lead">{{ lead }}</p>
      <p v-if="dueTotal > 0 && !dueError" class="launch__hint">
        本轮 {{ dueRoundCount }} 道 · 约 10–15 分钟
      </p>

      <div class="launch__actions">
        <button
          v-if="canStart"
          class="btn btn--primary"
          type="button"
          @click="emit('start')"
        >
          开始混刷
          <span class="launch__count">{{ dueRoundCount }}</span>
        </button>
        <button v-else-if="dueLoading" class="btn btn--primary" type="button" disabled>
          正在整理队列…
        </button>
        <RouterLink v-else class="btn btn--primary" to="/questions">
          去错题本挑一道
        </RouterLink>
        <RouterLink class="btn btn--ghost" to="/stats">查看学习统计 →</RouterLink>
      </div>

      <div class="launch__art" aria-hidden="true">
        <div class="launch__art-inner">
          <slot name="art">
            <HomeMascot />
          </slot>
        </div>
      </div>
    </div>

    <aside class="launch__panel" aria-label="今日待复习队列">
      <div class="launch__panel-head">
        <span>今日队列</span>
        <span>DUE QUEUE</span>
      </div>

      <div class="launch__due">
        <b>{{ dueLoading ? '—' : dueTotal }}</b>
        <span>道待复习</span>
      </div>

      <div v-if="dueLoading" class="launch__skeleton" aria-hidden="true">
        <span v-for="index in 4" :key="index" class="launch__skeleton-row" />
      </div>

      <p v-else-if="dueError" class="launch__panel-state">队列暂不可用</p>

      <ul v-else-if="subjects.length" class="launch__subjects">
        <li v-for="[name, count] in subjects" :key="name">
          <span>{{ name }}</span>
          <b>{{ count }}</b>
        </li>
      </ul>

      <p v-else class="launch__panel-state">今天已清空</p>

      <p class="launch__fact">{{ subjectScopeText }}</p>
    </aside>
  </section>
</template>

<style scoped>
.launch {
  display: grid;
  grid-template-columns: minmax(0, 1.24fr) minmax(300px, 0.76fr);
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  animation: calm-rise-in 0.34s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.launch__main {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 24px 30px 26px;
}

.launch__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.launch__kicker {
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

.launch__kicker-mark {
  width: 6px;
  height: 6px;
  flex: none;
  background: var(--color-primary);
}

.launch__kicker-sep {
  color: var(--color-border-strong);
  font-weight: 400;
}

.launch__kicker-en {
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.launch__refresh:disabled :deep(svg) {
  animation: launch-spin 0.9s linear infinite;
}

@keyframes launch-spin {
  to {
    transform: rotate(360deg);
  }
}

.launch h1 {
  margin: 16px 0 0;
  color: var(--color-text-1);
  font-size: 40px;
  line-height: 1.12;
  font-weight: 700;
  letter-spacing: -0.025em;
}

.launch__lead {
  max-width: 560px;
  margin-top: 6px;
  color: var(--color-text-2);
  font-size: 15px;
  line-height: 24px;
  text-wrap: pretty;
}

.launch__hint {
  margin-top: 4px;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 18px;
}

.launch__actions {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: 18px;
}

.launch__count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 22px;
  height: 20px;
  padding: 0 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.18);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
}

.launch__art {
  position: absolute;
  right: 10px;
  bottom: -1px;
  z-index: 0;
  width: 150px;
  height: 104px;
  overflow: hidden;
  pointer-events: none;
  -webkit-mask-image: linear-gradient(to bottom, #000 0%, #000 calc(100% - 18px), transparent 100%);
  mask-image: linear-gradient(to bottom, #000 0%, #000 calc(100% - 18px), transparent 100%);
}

.launch__art-inner {
  position: absolute;
  top: 0;
  left: 50%;
  width: 150px;
  transform: translateX(-50%);
}

.launch__panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 20px 24px;
  border-left: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
}

.launch__panel-head {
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

.launch__panel-head span:last-child {
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.12em;
}

.launch__due {
  display: flex;
  align-items: baseline;
  gap: 7px;
  margin-top: 10px;
}

.launch__due b {
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: 54px;
  line-height: 1;
  font-weight: 700;
  letter-spacing: -0.04em;
  font-variant-numeric: tabular-nums;
}

.launch__due span {
  color: var(--color-text-3);
  font-size: 12px;
}

.launch__subjects {
  display: flex;
  flex-direction: column;
  gap: 0;
  margin: 14px 0 0;
  padding: 0;
  list-style: none;
}

.launch__subjects li {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
  padding: 7px 0;
  border-bottom: 1px solid var(--color-border);
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 18px;
}

.launch__subjects li:last-child {
  border-bottom: 0;
}

.launch__subjects span {
  min-width: 0;
  overflow-wrap: anywhere;
}

.launch__subjects b {
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

.launch__panel-state {
  margin-top: 14px;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.launch__skeleton {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 14px;
}

.launch__skeleton-row {
  display: block;
  height: 18px;
  border-radius: 3px;
  background: linear-gradient(90deg, #f2f3f5 25%, #e7eaee 37%, #f2f3f5 63%);
  background-size: 400% 100%;
  animation: launch-shimmer 1.3s ease infinite;
}

@keyframes launch-shimmer {
  0% {
    background-position: 100% 50%;
  }

  100% {
    background-position: 0 50%;
  }
}

.launch__fact {
  margin-top: auto;
  padding-top: 14px;
  border-top: 1px solid var(--color-border);
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 16px;
}

@media (max-width: 1023px) {
  .launch {
    grid-template-columns: minmax(0, 1fr);
  }

  .launch__panel {
    border-top: 1px solid var(--color-border);
    border-left: 0;
  }

  .launch__art {
    display: none;
  }
}

@media (max-width: 767px) {
  .launch__main {
    padding: 20px 18px 22px;
  }

  .launch h1 {
    margin-top: 12px;
    font-size: 30px;
  }

  .launch__lead {
    font-size: 14px;
    line-height: 22px;
  }

  .launch__panel {
    padding: 18px;
  }

  .launch__due b {
    font-size: 44px;
  }

  .launch__actions .btn {
    width: 100%;
  }
}
</style>
