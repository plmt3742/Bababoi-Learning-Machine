<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

export type IntakeMode = 'text' | 'image'

const props = defineProps<{
  modelValue: IntakeMode | null
  disabled?: boolean
}>()

const emit = defineEmits<{ 'update:modelValue': [value: IntakeMode] }>()

const stageRef = ref<HTMLDivElement | null>(null)
const hoverIndex = ref(-1)

const MODES: { key: IntakeMode; label: string; hint: string }[] = [
  { key: 'text', label: '文本录入', hint: '粘贴或输入题干，公式用 $...$ 包裹' },
  { key: 'image', label: '图片录入', hint: '拍照或上传，AI 识别后逐条确认' },
]

const selectedIndex = computed(() => MODES.findIndex((mode) => mode.key === props.modelValue))

function choose(index: number): void {
  if (props.disabled) return
  const mode = MODES[index]
  if (mode && mode.key !== props.modelValue) emit('update:modelValue', mode.key)
}

function onPointerMove(event: PointerEvent): void {
  if (event.pointerType === 'touch') return
  const stage = stageRef.value
  if (!stage) return
  const discs = [...stage.querySelectorAll<HTMLElement>('[data-orb-body]')]
  let next = -1
  discs.forEach((el, index) => {
    const rect = el.getBoundingClientRect()
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    if (Math.hypot(event.clientX - cx, event.clientY - cy) <= rect.width / 2) next = index
  })
  hoverIndex.value = next
}

function onPointerLeave(): void {
  hoverIndex.value = -1
}

onMounted(() => {
  const stage = stageRef.value
  stage?.addEventListener('pointermove', onPointerMove)
  stage?.addEventListener('pointerleave', onPointerLeave)
})

onBeforeUnmount(() => {
  const stage = stageRef.value
  stage?.removeEventListener('pointermove', onPointerMove)
  stage?.removeEventListener('pointerleave', onPointerLeave)
})
</script>

<template>
  <div ref="stageRef" class="choice-stage">
    <div class="choice-row" role="group" aria-label="选择录入方式">
      <button
        v-for="(mode, index) in MODES"
        :key="mode.key"
        class="choice"
        :class="{
          'is-hover': hoverIndex === index,
          'is-selected': selectedIndex === index,
        }"
        data-orb-body
        type="button"
        :aria-pressed="selectedIndex === index"
        :disabled="disabled"
        @click="choose(index)"
      >
        <span class="choice__label">{{ mode.label }}</span>
        <span class="choice__hint">{{ mode.hint }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.choice-stage {
  position: relative;
  height: 360px;
  margin-top: 10px;
}

.choice-row {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 112px;
}

.choice {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 9px;
  width: 246px;
  height: 246px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: center;
  cursor: pointer;
  transition: color 0.2s ease;
  -webkit-tap-highlight-color: transparent;
}

.choice:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 10px;
}

.choice__label {
  font-size: 21px;
  line-height: 30px;
  font-weight: 650;
  letter-spacing: -0.012em;
  transition: color 0.2s ease;
}

.choice__hint {
  max-width: 190px;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 19px;
}

.choice.is-hover .choice__label,
.choice.is-selected .choice__label {
  color: var(--color-primary-hover);
}

.choice.is-hover .choice__hint {
  color: var(--color-text-2);
}

.choice:disabled {
  cursor: progress;
}

@media (max-width: 767px) {
  .choice-stage {
    height: 280px;
  }

  .choice-row {
    gap: 28px;
  }

  .choice {
    width: 170px;
    height: 170px;
    gap: 6px;
  }

  .choice__label {
    font-size: 17px;
    line-height: 24px;
  }

  .choice__hint {
    max-width: 140px;
    font-size: 11px;
    line-height: 16px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .choice,
  .choice__label {
    transition: none;
  }
}
</style>
