<script setup lang="ts">
import { computed, ref } from 'vue'
import type { QuestionListItem } from '../../api/types'
import { weekDayDetail } from '../../utils/questionStats'
import type { WeekBar } from '../../utils/questionStats'

const props = defineProps<{
  bars: WeekBar[]
  items: QuestionListItem[]
}>()

const active = ref<number | null>(null)

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

const activeBar = computed(() =>
  active.value === null ? null : (props.bars[active.value] ?? null),
)

const activeDetail = computed(() =>
  activeBar.value ? weekDayDetail(props.items, activeBar.value.key) : null,
)

const activeDate = computed(() => {
  const key = activeBar.value?.key
  if (!key) return ''
  const [, month, day] = key.split('-').map(Number)
  return `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
})

const activeWeekday = computed(() => {
  const key = activeBar.value?.key
  if (!key) return ''
  const [year, month, day] = key.split('-').map(Number)
  return WEEKDAYS[new Date(year, (month ?? 1) - 1, day ?? 1).getDay()] ?? ''
})

const activeClock = computed(() => {
  const minute = activeDetail.value?.latestMinute
  if (minute === null || minute === undefined) return ''
  const hour = Math.floor(minute / 60)
  const rest = minute % 60
  return `${String(hour).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
})

const tipStyle = computed(() => {
  if (active.value === null) return {}
  const ratio = (active.value + 0.5) / Math.max(1, props.bars.length)
  return {
    left: `clamp(0px, calc(${ratio * 100}% - 89px), calc(100% - 178px))`,
  }
})

function dayLabel(index: number): string {
  const bar = props.bars[index]
  if (!bar) return '录入记录'
  const detail = weekDayDetail(props.items, bar.key)
  return `${bar.key} 录入 ${detail.total} 道`
}

function setActive(index: number): void {
  active.value = index
}

function clearActive(): void {
  active.value = null
}
</script>

<template>
  <div class="week-bars" role="group" aria-label="近七天每日录入">
    <button
      v-for="(day, index) in bars"
      :key="day.key"
      type="button"
      class="week-bars__day"
      :aria-label="dayLabel(index)"
      @mouseenter="setActive(index)"
      @focus="setActive(index)"
      @mouseleave="clearActive"
      @blur="clearActive"
    >
      <i :class="{ 'is-zero': !day.count }" :style="{ height: day.height }"></i>
      <small>{{ day.label }}</small>
    </button>

    <div v-if="activeBar && activeDetail" class="week-tip" :style="tipStyle" aria-hidden="true">
      <div class="week-tip__head">
        <span>{{ activeDate }} · {{ activeWeekday }}</span>
        <b>{{ activeDetail.total }} 道</b>
      </div>
      <template v-if="activeDetail.total">
        <div v-for="row in activeDetail.subjects" :key="row.subject" class="week-tip__row">
          <span class="week-tip__mark" />
          <span class="week-tip__subject">{{ row.subject }}</span>
          <b>{{ row.count }}</b>
        </div>
        <div v-if="activeDetail.otherSubjects" class="week-tip__row">
          <span class="week-tip__mark is-muted" />
          <span class="week-tip__subject">其他 {{ activeDetail.otherSubjects }} 个学科</span>
        </div>
        <p v-if="activeClock" class="week-tip__foot">最近录入 {{ activeClock }}</p>
      </template>
      <p v-else class="week-tip__foot">当天没有录入</p>
    </div>
  </div>
</template>

<style scoped>
.week-bars {
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: 7px;
  width: 100%;
  height: 52px;
  margin-top: 10px;
  pointer-events: auto;
}

.week-bars__day {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  height: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: default;
}

.week-bars__day i {
  display: block;
  width: 100%;
  max-width: 18px;
  border-radius: 2px 2px 0 0;
  background: var(--color-primary);
  transition: opacity 0.12s ease;
}

.week-bars__day i.is-zero {
  background: var(--color-border);
}

.week-bars__day:hover i,
.week-bars__day:focus-visible i {
  opacity: 0.72;
}

.week-bars__day:focus-visible {
  outline: 2px solid var(--color-primary-light-4);
  outline-offset: 2px;
  border-radius: 4px;
}

.week-bars__day small {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 9px;
  line-height: 12px;
}

.week-tip {
  position: absolute;
  top: calc(100% + 8px);
  z-index: 6;
  width: 178px;
  padding: 8px 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  box-shadow: var(--shadow-pop);
  pointer-events: none;
  animation: week-tip-in 120ms ease-out;
}

.week-tip__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 17px;
  white-space: nowrap;
}

.week-tip__head b {
  color: var(--color-text-1);
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.week-tip__row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 17px;
}

.week-tip__row b {
  margin-left: auto;
  color: var(--color-text-1);
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.week-tip__subject {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.week-tip__mark {
  flex: 0 0 auto;
  width: 6px;
  height: 6px;
  border-radius: 2px;
  background: var(--color-primary);
}

.week-tip__mark.is-muted {
  background: var(--color-border-strong);
}

.week-tip__foot {
  margin: 6px 0 0;
  padding-top: 6px;
  border-top: 1px solid var(--color-border);
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 16px;
  white-space: nowrap;
}

@keyframes week-tip-in {
  from {
    opacity: 0;
    transform: translateY(-3px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
</style>
