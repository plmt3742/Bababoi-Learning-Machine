import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrbStatus } from '../src/composables/useOrbStatus'

const success: OrbStatus = {
  mode: 'success',
  label: '完成',
  description: '',
  progress: 100,
}

const error: OrbStatus = {
  mode: 'error',
  label: '失败',
  description: '',
  progress: 100,
}

const thinking: OrbStatus = {
  mode: 'thinking',
  label: '思考中',
  description: '',
  progress: null,
}

async function loadStatusModule() {
  vi.resetModules()
  return import('../src/composables/useOrbStatus')
}

describe('useOrbStatus transient feedback', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows success for one second and then returns to idle', async () => {
    const { orbStatus, setOrbStatus, ORB_FLASH_MS } = await loadStatusModule()

    setOrbStatus('probe', success)
    expect(orbStatus.value.mode).toBe('success')

    vi.advanceTimersByTime(ORB_FLASH_MS - 1)
    expect(orbStatus.value.mode).toBe('success')

    vi.advanceTimersByTime(1)
    expect(orbStatus.value.mode).toBe('idle')
  })

  it('shows error for one second and returns to the stable state', async () => {
    const { orbStatus, setOrbStatus, ORB_FLASH_MS } = await loadStatusModule()

    setOrbStatus('stable', thinking)
    setOrbStatus('probe', error)
    expect(orbStatus.value.mode).toBe('error')

    vi.advanceTimersByTime(ORB_FLASH_MS)
    expect(orbStatus.value.mode).toBe('thinking')
  })

  it('does not extend the flash when the page republishes the same success', async () => {
    const { orbStatus, setOrbStatus, ORB_FLASH_MS } = await loadStatusModule()

    setOrbStatus('probe', success)
    vi.advanceTimersByTime(600)
    setOrbStatus('probe', { ...success })
    expect(orbStatus.value.mode).toBe('success')

    vi.advanceTimersByTime(ORB_FLASH_MS - 600)
    expect(orbStatus.value.mode).toBe('idle')
  })

  it('flashes again after the previous transient state has cleared', async () => {
    const { orbStatus, setOrbStatus, ORB_FLASH_MS } = await loadStatusModule()

    setOrbStatus('probe', success)
    vi.advanceTimersByTime(ORB_FLASH_MS)
    expect(orbStatus.value.mode).toBe('idle')

    setOrbStatus('probe', null)
    setOrbStatus('probe', success)
    expect(orbStatus.value.mode).toBe('success')
  })
})
