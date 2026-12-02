<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'
import type { QuestionListItem } from '../../api/types'
import MarkdownRenderer from '../common/MarkdownRenderer.vue'
import StatusChip from '../common/StatusChip.vue'
import HomeSectionNotice from './HomeSectionNotice.vue'
import { masteryStatusLabel, questionTypeLabel } from '../../utils/question'
import { formatStatsTime } from '../../utils/stats'
import { statusChipSpec } from '../../utils/statusChip'
import { parseApiTime } from '../../utils/time'

const props = withDefaults(
  defineProps<{
    questions: QuestionListItem[]
    errorText?: string
    totalCount?: number
  }>(),
  { errorText: '', totalCount: 0 },
)

const emit = defineEmits<{ retry: [] }>()

const DAY_WINDOW = 3
const DAY_INITIAL = 3
const DAY_STEP = 5
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

interface DayGroup {
  key: string
  date: Date
  items: QuestionListItem[]
}

const visibleCounts = ref<Record<string, number>>({})

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
}

function startOfDay(date: Date): Date {
  const next = new Date(date)
  next.setHours(0, 0, 0, 0)
  return next
}

function relativeDay(date: Date): string {
  const today = startOfDay(new Date())
  const target = startOfDay(date)
  const diff = Math.round((today.getTime() - target.getTime()) / 86_400_000)
  if (diff === 0) return '今天'
  if (diff === 1) return '昨天'
  return WEEKDAYS[date.getDay()]
}

const groups = computed<DayGroup[]>(() => {
  const map = new Map<string, DayGroup>()

  for (const question of props.questions) {
    const date = parseApiTime(question.created_at)
    if (Number.isNaN(date.getTime())) continue
    const key = dayKey(date)
    const group = map.get(key)
    if (group) {
      group.items.push(question)
    } else {
      map.set(key, { key, date, items: [question] })
    }
  }

  return [...map.values()]
    .sort((left, right) => right.date.getTime() - left.date.getTime())
    .slice(0, DAY_WINDOW)
})

const todayKey = computed(() => dayKey(new Date()))

const headerMeta = computed(() => {
  if (props.questions.length === 0) return ''
  const total = props.totalCount > 0 ? props.totalCount : props.questions.length
  return `${total} 道`
})

const latestLabel = computed(() =>
  props.questions.length > 0 ? formatStatsTime(props.questions[0]!.created_at) : '',
)

function dayLabel(group: DayGroup): string {
  return `${pad(group.date.getMonth() + 1)}-${pad(group.date.getDate())}`
}

function visibleCount(group: DayGroup): number {
  return visibleCounts.value[group.key] ?? Math.min(DAY_INITIAL, group.items.length)
}

function hiddenCount(group: DayGroup): number {
  return Math.max(0, group.items.length - visibleCount(group))
}

function visibleItems(group: DayGroup): QuestionListItem[] {
  return group.items.slice(0, visibleCount(group))
}

function expandDay(group: DayGroup): void {
  if (hiddenCount(group) === 0) return
  visibleCounts.value = {
    ...visibleCounts.value,
    [group.key]: Math.min(group.items.length, visibleCount(group) + DAY_STEP),
  }
}

function questionHint(question: QuestionListItem): string {
  if (question.question_type === 'blank') {
    const blanks = (question.excerpt.match(/_{2,}/g) ?? []).length
    return blanks > 0 ? `补全题目中的 ${blanks} 处空格` : '补全题目中的空格'
  }
  if (question.question_type === 'choice') return '从选项中选择正确答案'
  return '写出完整解答过程'
}

function visibleTags(question: QuestionListItem) {
  return question.tags.slice(0, 3)
}

function tagOverflow(question: QuestionListItem): number {
  return Math.max(0, question.tags.length - 3)
}

function questionTime(value: string): string {
  const date = parseApiTime(value)
  if (Number.isNaN(date.getTime())) return '—'
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}
</script>

<template>
  <section class="recent" aria-labelledby="home-recent-title">
    <header class="sec-head">
      <span class="sec-no">05</span>
      <h2 id="home-recent-title" class="sec-title">最近错题</h2>
      <span v-if="questions.length > 0" class="sec-meta">
        {{ headerMeta }}
        <i aria-hidden="true"></i>
        最近录入 {{ latestLabel }}
      </span>
      <RouterLink class="sec-link" to="/questions">
        查看全部
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="m9 6 6 6-6 6" />
        </svg>
      </RouterLink>
    </header>

    <HomeSectionNotice
      v-if="errorText"
      tone="error"
      :title="questions.length > 0 ? '最近错题刷新失败' : '最近错题加载失败'"
      :message="errorText"
      action-label="重试"
      @action="emit('retry')"
    />

    <HomeSectionNotice
      v-else-if="questions.length === 0"
      title="还没有错题"
      message="录入第一道错题后，AI 会分析考点并生成 3 道相似题。"
      action-label="录入错题"
      action-to="/questions/new"
    />

    <div v-if="questions.length > 0" class="timeline">
      <section
        v-for="(group, groupIndex) in groups"
        :key="group.key"
        class="day"
        :class="{ 'day--today': group.key === todayKey }"
        :style="{ '--day-index': groupIndex }"
        :aria-label="`${dayLabel(group)} 录入的错题`"
      >
        <span class="day__pin" aria-hidden="true"></span>
        <header class="day__head">
          <time class="day__date" :datetime="group.key">{{ dayLabel(group) }}</time>
          <span class="day__dow">{{ relativeDay(group.date) }}</span>
          <span class="day__count">{{ group.items.length }} 道</span>
        </header>

        <ul class="day__rows">
          <li v-for="question in visibleItems(group)" :key="question.id">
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
                  {{ questionTime(question.created_at) }}
                </time>
              </span>

              <span class="entry__body">
                <span class="entry__main">
                  <span class="entry__stem">
                    <MarkdownRenderer :content="question.excerpt" compact />
                  </span>
                  <span class="entry__hint">{{ questionHint(question) }}</span>
                </span>

                <span class="entry__meta">
                  <span class="entry__meta-row">
                    <span class="entry__meta-label">知识点</span>
                    <span class="entry__meta-tags">
                      <span
                        v-for="tag in visibleTags(question)"
                        :key="tag.id"
                        class="entry__meta-tag"
                        >{{ tag.name }}</span
                      >
                      <span v-if="tagOverflow(question) > 0" class="entry__meta-more"
                        >+{{ tagOverflow(question) }}</span
                      >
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
          </li>
        </ul>

        <div v-if="hiddenCount(group) > 0" class="day__more">
          <button class="more" type="button" @click="expandDay(group)">
            <span class="more__dots" aria-hidden="true"><i></i><i></i><i></i></span>
            展开剩余 {{ hiddenCount(group) }} 道
            <svg
              class="more__chev"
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
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.sec-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}

.sec-no {
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.sec-title {
  margin: 0;
  font-size: 16px;
  line-height: 24px;
  font-weight: 650;
  letter-spacing: -0.01em;
}

.sec-meta {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 13px;
  line-height: 18px;
}

.sec-meta i {
  display: inline-block;
  width: 1px;
  height: 11px;
  margin: 0 9px;
  vertical-align: -1px;
  background: var(--color-border-strong);
}

.sec-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-left: auto;
  color: var(--color-primary-active);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  font-weight: 500;
}

.sec-link:hover {
  color: var(--color-primary);
}

.sec-link svg {
  width: 13px;
  height: 13px;
}

.timeline {
  position: relative;
  padding-left: 26px;
  animation: calm-fade-in 0.28s ease both;
}

.timeline::before {
  content: '';
  position: absolute;
  top: 6px;
  bottom: 10px;
  left: 3px;
  width: 1px;
  background: var(--color-page-rule);
}

.day {
  position: relative;
  padding-bottom: 18px;
  animation: calm-rise-in 0.3s cubic-bezier(0.22, 1, 0.36, 1) both;
  animation-delay: calc(var(--day-index, 0) * 45ms + 40ms);
}

.day:last-child {
  padding-bottom: 0;
}

.day__pin {
  position: absolute;
  top: 5px;
  left: -26px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--color-border-strong);
}

.day--today .day__pin {
  background: var(--color-primary);
  box-shadow: 0 0 0 3px var(--color-primary-soft);
}

.day__head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 8px;
}

.day__date {
  color: var(--color-text-2);
  font-family: var(--font-mono);
  font-size: 12.5px;
  line-height: 18px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.day--today .day__date {
  color: var(--color-text-1);
}

.day__dow {
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 16px;
}

.day--today .day__dow {
  color: var(--color-primary-active);
  font-weight: 600;
}

.day__count {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
}

.day__count::before {
  content: '·';
  margin-right: 6px;
  color: var(--color-border-strong);
}

.day__rows {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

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
}

.entry:hover {
  border-color: var(--color-border-strong);
  background: var(--color-surface-subtle);
  color: inherit;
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

.day__more {
  margin-top: 8px;
}

.more {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 12px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface);
  color: var(--color-text-2);
  font-size: 12.5px;
  line-height: 1;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease,
    color 0.15s ease;
}

.more:hover {
  border-color: var(--color-border-strong);
  background: var(--color-surface-subtle);
  color: var(--color-text-1);
}

.more__dots {
  display: inline-flex;
  gap: 3px;
}

.more__dots i {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: var(--color-text-3);
}

.more:hover .more__dots i {
  background: var(--color-primary);
}

.more__chev {
  width: 12px;
  height: 12px;
  color: var(--color-text-3);
}

.more:hover .more__chev {
  color: var(--color-primary-active);
}

@media (max-width: 1023px) {
  .entry__body {
    grid-template-columns: minmax(0, 1fr) minmax(170px, 210px) 44px;
    gap: 16px;
  }
}

@media (max-width: 767px) {
  .sec-head {
    flex-wrap: wrap;
    row-gap: 2px;
  }

  .sec-meta {
    order: 3;
    width: 100%;
  }

  .timeline {
    padding-left: 22px;
  }

  .day__pin {
    left: -22px;
  }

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
  .entry__go,
  .more {
    transition: none;
  }
}
</style>
