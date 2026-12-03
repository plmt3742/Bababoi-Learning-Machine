<script setup lang="ts">
import { RouterLink } from 'vue-router'
import type { StatsWeakKnowledgePoint } from '../../api/types'
import { knowledgePointDescription } from '../../utils/question'
import { formatAccuracy } from '../../utils/stats'

defineProps<{
  points: StatsWeakKnowledgePoint[]
}>()

function rank(index: number): string {
  return String(index + 1).padStart(2, '0')
}
</script>

<template>
  <div class="weak">
    <template v-if="points.length">
      <ol class="weak__list">
        <li v-for="(point, index) in points" :key="point.name">
          <RouterLink
            class="weak__card"
            :to="{ name: 'questions', query: { tag: point.name } }"
            :aria-label="`查看「${point.name}」相关错题`"
          >
            <span class="weak__rank">{{ rank(index) }}</span>

            <span class="weak__main">
              <span class="weak__name">{{ point.name }}</span>
              <span class="weak__desc">{{ knowledgePointDescription(point.name) }}</span>
            </span>

            <span class="weak__meta">
              <span class="weak__wrong">
                <small>错误</small>
                <span class="weak__wrong-value">
                  <b>{{ point.wrong_count }}</b
                  ><span>次</span>
                </span>
              </span>
              <span class="weak__meta-line">
                练习 {{ point.total_count }} 次 · 正确率
                {{ formatAccuracy(point.accuracy, point.total_count) }}
              </span>
            </span>

            <span class="weak__go" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="m9 6 6 6-6 6" />
              </svg>
            </span>
          </RouterLink>
        </li>
      </ol>
    </template>

    <div v-else class="weak__empty">
      <span class="weak__empty-icon" aria-hidden="true">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M12 3 3 7.5 12 12l9-4.5L12 3Z" />
          <path d="m3 12 9 4.5 9-4.5" />
          <path d="m3 16.5 9 4.5 9-4.5" />
        </svg>
      </span>
      <div>
        <p>暂无薄弱知识点</p>
        <span>完成练习后，这里会按错误次数列出需要复习的知识点。</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.weak {
  min-width: 0;
}

.weak__list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.weak__card {
  position: relative;
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) 196px 44px;
  align-items: center;
  gap: 18px;
  min-width: 0;
  padding: 14px 18px;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  color: inherit;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease;
}

.weak__card::before {
  content: '';
  position: absolute;
  top: 12px;
  bottom: 12px;
  left: 0;
  width: 2px;
  border-radius: 2px;
  background: var(--color-primary);
  transform: scaleY(0);
  transform-origin: center;
  transition: transform 0.18s ease;
}

.weak__card:hover::before,
.weak__card:focus-visible::before {
  transform: scaleY(1);
}

.weak__card:hover {
  border-color: var(--color-border-strong);
  background: var(--color-surface-hover);
  color: inherit;
}

.weak__card:focus-visible {
  outline-offset: -3px;
}

.weak__rank {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 20px;
}

.weak__main {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.weak__name {
  color: var(--color-text-1);
  font-size: 17px;
  line-height: 24px;
  font-weight: 650;
  letter-spacing: -0.01em;
  overflow-wrap: anywhere;
}

.weak__desc {
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
}

.weak__meta {
  display: flex;
  align-items: flex-end;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  padding-left: 16px;
  border-left: 1px solid var(--color-border);
}

.weak__wrong {
  display: inline-flex;
  align-items: baseline;
  gap: 7px;
}

.weak__wrong small {
  color: var(--color-text-3);
  font-size: 10px;
  line-height: 18px;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.weak__wrong-value {
  display: inline-flex;
  align-items: baseline;
  gap: 2px;
  color: var(--color-danger-text);
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.weak__wrong-value b {
  font-size: 21px;
  line-height: 24px;
  font-weight: 650;
  letter-spacing: -0.02em;
}

.weak__wrong-value span {
  color: var(--color-text-3);
  font-family: var(--font-sans);
  font-size: 10px;
  font-weight: 400;
}

.weak__meta-line {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 18px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.weak__go {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
  transition:
    background-color 0.16s ease,
    color 0.16s ease,
    transform 0.16s ease;
}

.weak__go svg {
  width: 18px;
  height: 18px;
}

.weak__card:hover .weak__go,
.weak__card:focus-visible .weak__go {
  background: var(--color-primary);
  color: var(--color-on-primary);
  transform: translateX(1px);
}

.weak__empty {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
  padding: var(--space-5) var(--space-6);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
}

.weak__empty-icon {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  flex: none;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg);
  color: var(--color-text-3);
}

.weak__empty-icon svg {
  width: 20px;
  height: 20px;
}

.weak__empty p {
  color: var(--color-text-1);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  font-weight: 600;
}

.weak__empty span {
  display: block;
  max-width: 44ch;
  color: var(--color-text-3);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  text-wrap: pretty;
}

@media (max-width: 900px) {
  .weak__card {
    grid-template-columns: 24px minmax(0, 1fr) 40px;
    grid-template-areas:
      'rank main go'
      '. meta meta';
    gap: 8px 12px;
    padding: 12px 16px;
  }

  .weak__rank {
    grid-area: rank;
  }

  .weak__main {
    grid-area: main;
  }

  .weak__meta {
    grid-area: meta;
    align-items: center;
    flex-direction: row;
    flex-wrap: wrap;
    justify-content: flex-start;
    gap: 4px 14px;
    margin-top: 2px;
    padding: 8px 0 0;
    border-top: 1px solid var(--color-border);
    border-left: 0;
  }

  .weak__go {
    grid-area: go;
    width: 40px;
    height: 40px;
  }
}

@media (max-width: 767px) {
  .weak__card {
    grid-template-columns: 22px minmax(0, 1fr) 36px;
    padding: 12px 14px;
  }

  .weak__name {
    font-size: 16px;
    line-height: 23px;
  }

  .weak__go {
    width: 36px;
    height: 36px;
  }

  .weak__go svg {
    width: 16px;
    height: 16px;
  }

  .weak__empty {
    padding: var(--space-4);
  }
}
</style>
