<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { formatAccuracy, formatTrendDay, formatTrendDayShort } from '../../utils/stats'
import type { StatsTrendPoint } from '../../api/types'
import {
  buildPulseAreaPath,
  buildPulseCoordinates,
  buildPulseLinePath,
  buildPulseTicks,
} from '../../utils/pulse'

const props = defineProps<{
  points: StatsTrendPoint[]
}>()

const gradientId = `pulse-area-${useId()}`

/**
 * One geometry description feeds the curve, the grid, the y ticks and the
 * absolutely positioned dots. Keeping a single padTop/padBottom pair is what
 * prevents points, labels and gridlines from drifting apart.
 */
const PAD_TOP = 20
const PAD_BOTTOM = 8

function accuracyOf(point: StatsTrendPoint): number | null {
  return point.practice_count > 0 ? point.correct_count / point.practice_count : null
}

const active = ref<number | null>(null)
const coords = computed(() =>
  buildPulseCoordinates(props.points, { padTop: PAD_TOP, padBottom: PAD_BOTTOM }),
)
const isEmpty = computed(() =>
  props.points.every((point) => Math.max(0, point.practice_count) === 0),
)
const baselineY = computed(() => 100 - PAD_BOTTOM)
const linePath = computed(() => buildPulseLinePath(coords.value))
const areaPath = computed(() => buildPulseAreaPath(coords.value, baselineY.value))
const values = computed(() => props.points.map((point) => Math.max(0, point.practice_count)))
const maxCount = computed(() => Math.max(1, ...values.value))
const ticks = computed(() => buildPulseTicks(maxCount.value))
const activeCoord = computed(
  () => coords.value.find((coord) => coord.index === active.value) ?? null,
)
const activePoint = computed(() =>
  activeCoord.value ? (props.points[activeCoord.value.index] ?? null) : null,
)
const valueCoords = computed(() => coords.value.filter((coord) => coord.value > 0))
const pointLabels = computed(() => props.points.map((point) => formatTrendDayShort(point.date)))
const chartLabel = computed(() =>
  props.points.length
    ? `近七天练习次数：${props.points
        .map((point) => `${formatTrendDay(point.date)} ${point.practice_count} 次`)
        .join('，')}`
    : '近七天练习次数：暂无数据',
)
const detailText = computed(() => {
  if (!props.points.length) return '还没有练习记录'
  const recent = [...props.points].reverse().find((point) => point.practice_count > 0)
  if (!recent) return '近七天还没有练习'
  return `最近一次练习 ${recent.date.slice(5)} · ${recent.practice_count} 次 · 正确率 ${formatAccuracy(accuracyOf(recent), recent.practice_count)}`
})
const pointLabel = (index: number) => {
  const point = props.points[index]
  return `${point.date}：练习 ${point.practice_count} 次，答对 ${point.correct_count} 次，正确率 ${formatAccuracy(accuracyOf(point), point.practice_count)}`
}
const setActive = (index: number) => {
  active.value = index
}
const clearActive = () => {
  active.value = null
}
const tickY = (tick: number) =>
  100 - PAD_BOTTOM - (tick / maxCount.value) * (100 - PAD_BOTTOM - PAD_TOP)
const revealDelay = (index: number) => `${140 + index * 140}ms`
const bandLeft = (index: number) => {
  if (index === 0) return 0
  const step = 100 / Math.max(1, coords.value.length - 1)
  return coords.value[index].x - step / 2
}
const bandWidth = (index: number) => {
  const n = coords.value.length
  if (n <= 1) return 100
  if (index === 0) return coords.value[1].x / 2
  if (index === n - 1) return 100 - bandLeft(index)
  return 100 / (n - 1)
}
</script>

<template>
  <figure class="pulse-chart" :class="{ 'is-empty': isEmpty }">
    <p class="pulse-chart__detail" :title="detailText">
      {{ detailText }}
    </p>
    <div class="pulse-chart__frame">
      <div class="pulse-chart__y" aria-hidden="true">
        <span v-for="tick in ticks" :key="`tick-${tick}`" :style="{ top: `${tickY(tick)}%` }">{{
          tick
        }}</span>
      </div>
      <div class="pulse-chart__plot" role="group" :aria-label="chartLabel">
        <svg
          class="pulse-chart__svg"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient :id="gradientId" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" style="stop-color: var(--color-primary); stop-opacity: 0.12" />
              <stop offset="100%" style="stop-color: var(--color-primary); stop-opacity: 0" />
            </linearGradient>
          </defs>
          <line
            v-for="tick in ticks"
            :key="`grid-${tick}`"
            class="pulse-chart__grid"
            :class="{ 'is-zero': tick === 0 }"
            x1="0"
            :y1="tickY(tick)"
            x2="100"
            :y2="tickY(tick)"
          />
          <template v-if="!isEmpty">
            <g class="pulse-chart__series">
              <path
                class="pulse-chart__area"
                :d="areaPath"
                :style="{ fill: `url(#${gradientId})` }"
              />
              <path class="pulse-chart__line" :d="linePath" />
            </g>
          </template>
        </svg>
        <span
          v-if="activeCoord"
          class="pulse-chart__guide"
          :style="{ left: `${activeCoord.x}%` }"
          aria-hidden="true"
        />
        <div
          v-if="activeCoord && activePoint"
          class="pulse-chart__tip"
          :class="{ 'is-below': activeCoord.y < 50 }"
          :style="{
            left: `clamp(90px, ${activeCoord.x}%, calc(100% - 90px))`,
            top: `${activeCoord.y}%`,
          }"
          aria-hidden="true"
        >
          <div class="pulse-chart__tip-head">
            <span>{{ activePoint.date }}</span>
            <b>练习 {{ activePoint.practice_count }} 次</b>
          </div>
          <div class="pulse-chart__tip-row">
            <span class="pulse-chart__tip-mark" />
            <span>答对 {{ activePoint.correct_count }} 次</span>
            <b>正确率 {{ formatAccuracy(accuracyOf(activePoint), activePoint.practice_count) }}</b>
          </div>
        </div>
        <span
          v-for="coord in valueCoords"
          :key="`value-${coord.date}`"
          class="pulse-chart__value"
          :class="{
            'is-active': active !== null && coord.index === active,
            'is-today': coord.index === coords.length - 1,
          }"
          :style="{
            left: `${coord.x}%`,
            top: `${coord.y}%`,
            animationDelay: revealDelay(coord.index),
          }"
          >{{ coord.value }}</span
        >
        <button
          v-for="coord in coords"
          :key="`point-${coord.date}`"
          type="button"
          class="pulse-chart__point"
          :class="{
            'is-active': active !== null && coord.index === active,
            'is-today': coord.index === coords.length - 1,
            'is-empty': isEmpty,
          }"
          :style="{
            left: `${coord.x}%`,
            top: `${coord.y}%`,
            animationDelay: revealDelay(coord.index),
          }"
          aria-hidden="true"
          tabindex="-1"
        >
          <span class="pulse-chart__dot" />
        </button>
        <div class="pulse-chart__hits">
          <button
            v-for="(coord, index) in coords"
            :key="`hit-${coord.date}`"
            type="button"
            class="pulse-chart__hit"
            :style="{
              left: `${bandLeft(index)}%`,
              width: `${bandWidth(index)}%`,
            }"
            :aria-label="pointLabel(index)"
            @mouseenter="setActive(index)"
            @focus="setActive(index)"
            @mouseleave="clearActive"
            @blur="clearActive"
            @click="setActive(index)"
          />
        </div>
      </div>
      <div class="pulse-chart__axis-gutter" aria-hidden="true" />
      <ol class="pulse-chart__axis" aria-hidden="true">
        <li
          v-for="(coord, index) in coords"
          :key="`axis-${coord.date}`"
          class="pulse-chart__axis-label"
          :class="{
            'is-active': active !== null && index === active,
            'is-today': index === coords.length - 1,
          }"
          :style="{ left: `${coord.x}%` }"
        >
          {{ pointLabels[index] }}
        </li>
      </ol>
    </div>
  </figure>
</template>

<style scoped>
.pulse-chart {
  margin-top: 8px;
}

.pulse-chart__detail {
  margin: 0 0 6px;
  overflow: hidden;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  text-overflow: ellipsis;
}

/*
 * Two columns: a fixed gutter for the y ticks and one shared column for the
 * plot and the x axis. Plot and axis therefore always have identical width,
 * which is what keeps every dot directly above its date label.
 */
.pulse-chart__frame {
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr);
  row-gap: 8px;
}

.pulse-chart__y {
  position: relative;
  grid-column: 1;
  grid-row: 1;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 14px;
  font-variant-numeric: tabular-nums;
}

.pulse-chart__y span {
  position: absolute;
  right: 7px;
  transform: translateY(-50%);
}

.pulse-chart__plot {
  position: relative;
  grid-column: 2;
  grid-row: 1;
  height: 112px;
}

.pulse-chart__svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
}

.pulse-chart__grid {
  stroke: var(--color-border-2);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
  opacity: 0.8;
}

.pulse-chart__grid.is-zero {
  stroke: var(--color-border-strong);
}

.pulse-chart__series {
  animation: pulse-series-draw 900ms cubic-bezier(0.4, 0, 0.2, 1) 140ms both;
}

.pulse-chart__area {
  fill: var(--color-primary-soft);
}

.pulse-chart__line {
  fill: none;
  stroke: var(--color-primary);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}

.pulse-chart__value {
  position: absolute;
  z-index: 4;
  transform: translate(-50%, calc(-100% - 6px));
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 14px;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
  animation: pulse-fade-in 200ms ease-out both;
  transition: color 160ms ease;
}

.pulse-chart__value.is-active {
  color: var(--color-text-1);
}

.pulse-chart__value.is-today {
  color: var(--color-primary);
}

.pulse-chart__guide {
  position: absolute;
  top: 0;
  bottom: 0;
  z-index: 1;
  width: 0;
  border-left: 1px dashed var(--color-border-strong);
  transform: translateX(-0.5px);
  pointer-events: none;
}

.pulse-chart__tip {
  position: absolute;
  z-index: 5;
  min-width: 178px;
  padding: 8px 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  box-shadow: var(--shadow-pop);
  transform: translate(-50%, -100%) translateY(-8px);
  pointer-events: none;
  animation: pulse-fade-in 120ms ease-out;
}

.pulse-chart__tip.is-below {
  transform: translate(-50%, 0) translateY(8px);
}

.pulse-chart__tip-head,
.pulse-chart__tip-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 18px;
  font-size: 12px;
  line-height: 17px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.pulse-chart__tip-head {
  color: var(--color-text-3);
}

.pulse-chart__tip-row {
  align-items: center;
  justify-content: flex-start;
  gap: 6px;
  color: var(--color-text-2);
}

.pulse-chart__tip-head b,
.pulse-chart__tip-row b {
  color: var(--color-text-1);
  font-weight: 600;
}

.pulse-chart__tip-row b {
  margin-left: auto;
}

.pulse-chart__tip-mark {
  flex: 0 0 auto;
  width: 6px;
  height: 6px;
  border-radius: 2px;
  background: var(--color-primary);
}

.pulse-chart__point {
  position: absolute;
  z-index: 2;
  display: grid;
  width: 24px;
  height: 24px;
  margin: 0;
  padding: 0;
  place-items: center;
  border: 0;
  border-radius: 50%;
  background: transparent;
  transform: translate(-50%, -50%);
  pointer-events: none;
  animation: pulse-fade-in 200ms ease-out both;
}

.pulse-chart__hits {
  position: absolute;
  inset: 0;
  z-index: 3;
}

.pulse-chart__hit {
  position: absolute;
  top: 0;
  bottom: 0;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
}

.pulse-chart__hit:focus-visible {
  outline: 2px solid var(--color-primary-light-4);
  outline-offset: -2px;
  border-radius: 4px;
}

.pulse-chart__dot {
  width: 7px;
  height: 7px;
  border: 2px solid var(--color-bg-2);
  border-radius: 50%;
  background: var(--color-primary);
  box-sizing: content-box;
  transition:
    transform 160ms ease,
    box-shadow 160ms ease,
    border-color 160ms ease,
    background-color 160ms ease;
}

.pulse-chart__point.is-active .pulse-chart__dot {
  box-shadow: 0 0 0 5px var(--color-primary-soft);
  transform: scale(1.2);
}

.pulse-chart__point.is-today .pulse-chart__dot {
  box-shadow: 0 0 0 4px var(--color-primary-softer);
}

.pulse-chart__point.is-active.is-today .pulse-chart__dot {
  box-shadow: 0 0 0 5px var(--color-primary-soft);
}

/* Quiet empty state: no fake line, just the seven-day baseline scaffold. */
.pulse-chart.is-empty .pulse-chart__point .pulse-chart__dot {
  width: 3px;
  height: 3px;
  border: 1.5px solid var(--color-border-strong);
  background: var(--color-surface);
  box-shadow: none;
}

.pulse-chart.is-empty .pulse-chart__point.is-today .pulse-chart__dot {
  border-color: var(--color-primary);
}

.pulse-chart.is-empty .pulse-chart__point.is-active .pulse-chart__dot {
  border-color: var(--color-text-2);
  box-shadow: 0 0 0 4px var(--color-fill);
  transform: none;
}

.pulse-chart__axis {
  position: relative;
  grid-column: 2;
  grid-row: 2;
  height: 16px;
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
}

.pulse-chart__axis-label {
  position: absolute;
  top: 0;
  white-space: nowrap;
  transform: translateX(-50%);
  transition: color 160ms ease;
}

.pulse-chart__axis-label.is-active {
  color: var(--color-text-1);
}

.pulse-chart__axis-label.is-today {
  color: var(--color-primary);
  font-weight: 600;
}

@keyframes pulse-series-draw {
  from {
    clip-path: inset(-2px calc(100% + 2px) -2px -2px);
  }

  to {
    clip-path: inset(-2px -2px -2px -2px);
  }
}

@keyframes pulse-fade-in {
  from {
    opacity: 0;
  }
}

@media (max-width: 768px) {
  .pulse-chart__frame {
    grid-template-columns: 18px minmax(0, 1fr);
  }

  .pulse-chart__plot {
    height: 100px;
  }

  .pulse-chart__y span {
    right: 5px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .pulse-chart__series,
  .pulse-chart__point,
  .pulse-chart__value,
  .pulse-chart__tip {
    animation: none;
  }

  .pulse-chart__dot {
    transition: none;
  }
}
</style>
