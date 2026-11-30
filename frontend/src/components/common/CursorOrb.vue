<script setup lang="ts">
import { ref } from 'vue'
import { useCursorOrb, type CursorOrbMode } from '../../composables/useCursorOrb'

const props = withDefaults(defineProps<{ mode?: CursorOrbMode }>(), { mode: 'idle' })

const base = ref<HTMLCanvasElement | null>(null)
const top = ref<HTMLCanvasElement | null>(null)

useCursorOrb(base, { mode: () => props.mode, topCanvas: top })
</script>

<template>
  <canvas ref="base" class="cursor-orb cursor-orb--base" aria-hidden="true" />
  <canvas ref="top" class="cursor-orb cursor-orb--top" aria-hidden="true" />
</template>

<style scoped>
.cursor-orb {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
  border-radius: inherit;
}

.cursor-orb--base {
  z-index: 0;
}

.cursor-orb--top {
  z-index: 2;
}

@media print {
  .cursor-orb {
    display: none;
  }
}
</style>
