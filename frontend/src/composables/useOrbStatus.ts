import { computed, reactive, ref } from 'vue'
import type { CursorOrbMode } from './useCursorOrb'

export interface OrbStatus {
  mode: CursorOrbMode
  label: string
  description: string
  progress?: number | null
}

const IDLE: OrbStatus = {
  mode: 'idle',
  label: '静息',
  description: '背景光球保持低亮度蓝色。',
  progress: null,
}

const PRIORITY: Record<CursorOrbMode, number> = {
  idle: 0,
  success: 2,
  thinking: 3,
  generating: 4,
  error: 5,
}

const sources = reactive(new Map<string, OrbStatus>())
const flash = ref<OrbStatus | null>(null)
let flashTimer: number | null = null

const active = computed<OrbStatus>(() => {
  let best: OrbStatus | null = null
  for (const candidate of sources.values()) {
    if (!best || PRIORITY[candidate.mode] >= PRIORITY[best.mode]) best = candidate
  }
  return best ?? IDLE
})

export const orbStatus = computed<OrbStatus>(() => flash.value ?? active.value)

function clearFlash(): void {
  if (flashTimer !== null) {
    window.clearTimeout(flashTimer)
    flashTimer = null
  }
  flash.value = null
}

export function setOrbStatus(source: string, status: OrbStatus | null): void {
  if (!status || status.mode === 'idle') sources.delete(source)
  else sources.set(source, status)
  if (status && status.mode !== 'success') clearFlash()
}

export function clearOrbStatus(source: string): void {
  sources.delete(source)
}

export function flashOrbStatus(status: OrbStatus, ttl = 2600): void {
  clearFlash()
  flash.value = status
  flashTimer = window.setTimeout(() => {
    flash.value = null
    flashTimer = null
  }, ttl)
}

export function useOrbStatus(): {
  status: typeof orbStatus
  set: typeof setOrbStatus
  clear: typeof clearOrbStatus
  flash: typeof flashOrbStatus
} {
  return { status: orbStatus, set: setOrbStatus, clear: clearOrbStatus, flash: flashOrbStatus }
}
