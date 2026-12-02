<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import type { QuestionListItem } from '../../api/types'
import MarkdownRenderer from '../common/MarkdownRenderer.vue'
import StatusChip from '../common/StatusChip.vue'
import { masteryStatusLabel, questionTypeLabel } from '../../utils/question'
import { statusChipSpec } from '../../utils/statusChip'
import { parseApiTime } from '../../utils/time'

const props = withDefaults(
  defineProps<{
    question: QuestionListItem
    /** 顶部时间显示到分钟还是带日期；按天分组的列表只显示时刻。 */
    timeFormat?: 'time' | 'datetime'
  }>(),
  { timeFormat: 'datetime' },
)

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function questionHint(question: QuestionListItem): string {
  if (question.question_type === 'blank') {
    const blanks = (question.excerpt.match(/_{2,}/g) ?? []).length
    return blanks > 0 ? `补全题目中的 ${blanks} 处空格` : '补全题目中的空格'
  }
  if (question.question_type === 'choice') return '从选项中选择正确答案'
  return '写出完整解答过程'
}

const hint = computed(() => questionHint(props.question))

const visibleTags = computed(() => props.question.tags.slice(0, 3))
const tagOverflow = computed(() => Math.max(0, props.question.tags.length - 3))

const timeLabel = computed(() => {
  const date = parseApiTime(props.question.created_at)
  if (Number.isNaN(date.getTime())) return '—'
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  if (props.timeFormat === 'time') return clock
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${clock}`
})
</script>

<template>
  <RouterLink
    class="entry"
    :to="`/questions/${question.id}`"
    :aria-label="`查看错题：${question.excerpt}`"
  >
    <span class="entry__top">
      <span class="entry__subject">{{ question.subject }}</span>
      <span class="entry__type">
        <svg
          v-if="question.question_type === 'choice'"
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
          v-else-if="question.question_type === 'blank'"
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
        {{ questionTypeLabel(question.question_type) }}
      </span>
      <StatusChip
        class="entry__flag"
        :label="masteryStatusLabel(question.mastery_status)"
        v-bind="statusChipSpec(question.mastery_status)"
      />
      <time class="entry__time" :datetime="question.created_at">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3 2" />
        </svg>
        {{ timeLabel }}
      </time>
    </span>

    <span class="entry__body">
      <span class="entry__main">
        <span class="entry__stem">
          <MarkdownRenderer :content="question.excerpt" compact />
        </span>
        <span class="entry__hint">{{ hint }}</span>
      </span>

      <span class="entry__meta">
        <span class="entry__meta-row">
          <span class="entry__meta-label">知识点</span>
          <span class="entry__meta-tags">
            <span v-for="tag in visibleTags" :key="tag.id" class="entry__meta-tag">{{
              tag.name
            }}</span>
            <span v-if="tagOverflow > 0" class="entry__meta-more">+{{ tagOverflow }}</span>
          </span>
        </span>
      </span>

      <span class="entry__go" aria-hidden="true">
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
    </span>
  </RouterLink>
</template>

<style scoped>
.entry {
  display: block;
  padding: 14px 20px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  color: inherit;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease;
  animation: calm-rise-in 0.28s cubic-bezier(0.22, 1, 0.36, 1) both;
  animation-delay: calc(var(--entry-index, 0) * 22ms);
}

.entry:hover {
  border-color: var(--color-border-strong);
  background: var(--color-surface-subtle);
  color: inherit;
}

.entry:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.entry__top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.entry__subject {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 18px;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.entry__subject::before {
  content: '';
  width: 2px;
  height: 12px;
  border-radius: 1px;
  background: var(--color-primary);
}

.entry__type {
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

.entry__type svg {
  width: 12px;
  height: 12px;
}

.entry__flag {
  margin-left: auto;
}

.entry__time {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 18px;
  font-variant-numeric: tabular-nums;
}

.entry__time svg {
  width: 12px;
  height: 12px;
  opacity: 0.8;
}

.entry__body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(190px, 250px) 44px;
  align-items: center;
  gap: 20px;
  margin-top: 8px;
}

.entry__main {
  display: block;
  min-width: 0;
}

.entry__stem {
  display: block;
  overflow: hidden;
  color: var(--color-text-1);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.entry__stem :deep(.markdown-renderer) {
  color: var(--color-text-1);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
}

.entry__stem :deep(p) {
  display: -webkit-box;
  overflow: hidden;
  text-wrap: pretty;
  margin: 0;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.entry__stem :deep(.katex-display) {
  display: inline;
  margin: 0;
}

.entry__hint {
  display: block;
  margin-top: 3px;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
}

.entry__meta {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  padding-left: 20px;
  border-left: 1px solid var(--color-border);
}

.entry__meta-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.entry__meta-label {
  flex: none;
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 18px;
  letter-spacing: 0.04em;
}

.entry__meta-value {
  overflow: hidden;
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 18px;
  font-weight: 500;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.entry__meta-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  min-width: 0;
}

.entry__meta-tag,
.entry__meta-more {
  padding: 0 6px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 17px;
  white-space: nowrap;
}

.entry__meta-more {
  border-color: transparent;
  padding: 0;
}

.entry__go {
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

.entry__go svg {
  width: 28px;
  height: 28px;
}

.entry:hover .entry__go,
.entry:focus-visible .entry__go {
  background: var(--color-primary);
  color: var(--color-on-primary);
  transform: translateX(2px);
}

@media (max-width: 1023px) {
  .entry__body {
    grid-template-columns: minmax(0, 1fr) minmax(170px, 210px) 44px;
    gap: 16px;
  }
}

@media (max-width: 767px) {
  .entry {
    padding: 12px 14px;
  }

  .entry__flag {
    margin-left: 0;
  }

  .entry__body {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .entry__meta {
    padding: 10px 0 0;
    border-top: 1px solid var(--color-border);
    border-left: 0;
  }

  .entry__go {
    align-self: flex-end;
    width: 40px;
    height: 40px;
  }

  .entry__go svg {
    width: 24px;
    height: 24px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .entry,
  .entry__go {
    transition: none;
  }
}
</style>
