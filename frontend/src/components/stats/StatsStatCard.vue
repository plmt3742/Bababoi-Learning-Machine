<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps<{
  label: string
  value: string
  hint?: string
}>()

const displayValue = ref(props.value)
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
let countFrame = 0
let hasPainted = false

function parseValue(value: string): { number: number; suffix: string } | null {
  const match = /^(\d+)(.*)$/.exec(value)
  if (!match) return null
  return { number: Number(match[1]), suffix: match[2] ?? '' }
}

function animateValue(value: string): void {
  cancelAnimationFrame(countFrame)
  const target = parseValue(value)
  if (!target || reduceMotion) {
    displayValue.value = value
    return
  }

  const from = hasPainted ? (parseValue(displayValue.value)?.number ?? 0) : 0
  hasPainted = true
  const start = performance.now()
  const duration = 520

  const step = (now: number): void => {
    const progress = Math.min(1, (now - start) / duration)
    const eased = 1 - Math.pow(1 - progress, 3)
    const current = Math.round(from + (target.number - from) * eased)
    displayValue.value = `${current}${target.suffix}`

    if (progress < 1) {
      countFrame = requestAnimationFrame(step)
    } else {
      displayValue.value = value
    }
  }

  countFrame = requestAnimationFrame(step)
}

watch(() => props.value, animateValue, { immediate: true })

onBeforeUnmount(() => {
  cancelAnimationFrame(countFrame)
})
</script>

<template>
  <article class="stat-card">
    <p class="stat-card__label">{{ label }}</p>
    <p class="stat-card__value" :class="{ 'stat-card__value--muted': value === '—' }">
      {{ displayValue }}
    </p>
    <p v-if="hint" class="stat-card__hint">{{ hint }}</p>
  </article>
</template>

<style scoped>
.stat-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-height: 136px;
  padding: var(--space-5);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  animation: calm-rise-in 0.3s cubic-bezier(0.22, 1, 0.36, 1) backwards;
  transition:
    border-color 0.16s ease,
    transform 0.16s ease;
}

.stat-card:hover {
  border-color: var(--color-border-strong);
  transform: translateY(-2px);
}

.stat-card__label {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  color: var(--color-text-2);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  font-weight: 600;
}

.stat-card__label::before {
  content: '';
  width: 14px;
  height: 2px;
  flex: none;
  background: var(--color-primary);
}

.stat-card__value {
  margin-top: var(--space-1);
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: var(--text-2xl);
  line-height: var(--text-2xl-leading);
  font-weight: 600;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
}

.stat-card__value--muted {
  color: var(--color-text-3);
}

.stat-card__hint {
  margin-top: auto;
  padding-top: var(--space-2);
  color: var(--color-text-3);
  font-size: var(--text-sm);
  line-height: 20px;
}

@media (max-width: 767px) {
  .stat-card {
    min-height: 124px;
    padding: var(--space-4);
  }

  .stat-card__value {
    font-size: var(--text-xl);
    line-height: var(--text-xl-leading);
  }
}
</style>
