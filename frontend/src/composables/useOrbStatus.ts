import { computed, reactive, ref, watch } from 'vue'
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

export const ORB_FLASH_MS = 1000

const PRIORITY: Record<CursorOrbMode, number> = {
  idle: 0,
  success: 2,
  thinking: 3,
  generating: 4,
  error: 5,
}

const TRANSIENT_MODES = new Set<CursorOrbMode>(['success', 'error'])

interface Candidate {
  source: string
  status: OrbStatus
  key: string
}

const sources = reactive(new Map<string, OrbStatus>())

function pickCandidate(allowTransient: boolean): Candidate | null {
  let best: Candidate | null = null
  for (const [source, status] of sources) {
    if (!allowTransient && TRANSIENT_MODES.has(status.mode)) continue
    if (!best || PRIORITY[status.mode] >= PRIORITY[best.status.mode]) {
      best = { source, status, key: `${source}:${status.mode}` }
    }
  }
  return best
}

const top = computed(() => pickCandidate(true))
const stable = computed<OrbStatus>(() => pickCandidate(false)?.status ?? IDLE)

const flash = ref<{ key: string; status: OrbStatus } | null>(null)
let flashTimer: ReturnType<typeof setTimeout> | null = null

function clearFlash(): void {
  if (flashTimer !== null) {
    clearTimeout(flashTimer)
    flashTimer = null
  }
  flash.value = null
}

watch(
  () => top.value?.key ?? '',
  () => {
    const current = top.value
    if (!current || !TRANSIENT_MODES.has(current.status.mode)) {
      clearFlash()
      return
    }
    clearFlash()
    flash.value = { key: current.key, status: current.status }
    flashTimer = setTimeout(() => {
      flashTimer = null
      flash.value = null
    }, ORB_FLASH_MS)
  },
  { immediate: true, flush: 'sync' },
)

export const orbStatus = computed<OrbStatus>(() => flash.value?.status ?? stable.value)

export function setOrbStatus(source: string, status: OrbStatus | null): void {
  if (!status || status.mode === 'idle') sources.delete(source)
  else sources.set(source, status)
}

export function clearOrbStatus(source: string): void {
  sources.delete(source)
}

export function useOrbStatus(): {
  status: typeof orbStatus
  set: typeof setOrbStatus
  clear: typeof clearOrbStatus
} {
  return { status: orbStatus, set: setOrbStatus, clear: clearOrbStatus }
}
