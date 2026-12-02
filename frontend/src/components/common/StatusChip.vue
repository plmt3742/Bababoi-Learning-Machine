<script setup lang="ts">
import type { StatusChipMark, StatusChipTone } from '../../utils/statusChip'

withDefaults(
  defineProps<{
    label: string
    tone: StatusChipTone
    mark: StatusChipMark
    pulse?: boolean
  }>(),
  { pulse: false },
)
</script>

<template>
  <span class="chip" :class="`chip--${tone}`">
    <svg
      v-if="mark === 'check'"
      class="chip__mark"
      :class="{ 'is-pulse': pulse }"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="m2.5 6.4 2.4 2.4 4.6-5.2" />
    </svg>
    <svg
      v-else-if="mark === 'cross'"
      class="chip__mark"
      :class="{ 'is-pulse': pulse }"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <path d="m3 3 6 6M9 3l-6 6" />
    </svg>
    <span
      v-else
      class="chip__mark"
      :class="[`chip__mark--${mark}`, { 'is-pulse': pulse }]"
      aria-hidden="true"
    />
    {{ label }}
  </span>
</template>

<style scoped>
.chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 7px;
  border: 1px solid var(--color-border);
  border-radius: 3px;
  background: var(--color-surface);
  color: var(--color-text-2);
  font-size: var(--text-sm);
  line-height: 1;
  font-weight: 500;
  white-space: nowrap;
  vertical-align: middle;
}

.chip__mark {
  width: 9px;
  height: 9px;
  flex: none;
}

.chip__mark--ring {
  border: 1.5px solid currentColor;
  border-radius: 50%;
}

.chip__mark--half {
  border: 1.5px solid currentColor;
  border-radius: 50%;
  background: linear-gradient(to top, currentColor 50%, transparent 50%);
}

.chip__mark--dot {
  width: 7px;
  height: 7px;
  margin: 0 1px;
  border-radius: 50%;
  background: currentColor;
}

.is-pulse {
  animation: chip-pulse 1.6s ease-in-out infinite;
}

.chip--danger {
  color: var(--color-danger-text);
  border-color: var(--color-danger-border);
}

.chip--warning {
  color: var(--color-warning-text);
  border-color: var(--color-warning-border);
}

.chip--success {
  color: var(--color-success-text);
  border-color: var(--color-success-border);
}

.chip--primary {
  color: var(--color-primary-active);
  border-color: var(--color-primary-border);
  background: var(--color-primary-softer);
}

.chip--neutral {
  color: var(--color-text-3);
}

.chip--muted {
  color: var(--color-text-3);
  border-style: dashed;
}

@keyframes chip-pulse {
  0%,
  100% {
    opacity: 1;
  }

  50% {
    opacity: 0.3;
  }
}

@media (prefers-reduced-motion: reduce) {
  .is-pulse {
    animation: none;
  }
}
</style>
