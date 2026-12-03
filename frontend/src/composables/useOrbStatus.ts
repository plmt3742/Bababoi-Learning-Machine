import { computed, reactive } from 'vue'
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

export function pickOrbStatus(candidates: Iterable<OrbStatus>): OrbStatus {
  let best: OrbStatus | null = null
  for (const candidate of candidates) {
    if (!best || PRIORITY[candidate.mode] >= PRIORITY[best.mode]) best = candidate
  }
  return best ?? IDLE
}

export const orbStatus = computed<OrbStatus>(() => pickOrbStatus(sources.values()))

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
