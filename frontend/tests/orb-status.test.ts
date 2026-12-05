import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pickOrbStatus } from '../src/composables/useOrbStatus'
import type { OrbStatus } from '../src/composables/useOrbStatus'

function status(mode: OrbStatus['mode'], label: string): OrbStatus {
  return { mode, label, description: label, progress: null }
}

const success: OrbStatus = status('success', '完成')
const error: OrbStatus = status('error', '失败')
const thinking: OrbStatus = status('thinking', '思考中')

async function loadStatusModule() {
  vi.resetModules()
  return import('../src/composables/useOrbStatus')
}

describe('pickOrbStatus', () => {
  it('falls back to idle when no source is active', () => {
    expect(pickOrbStatus([]).mode).toBe('idle')
  })

  it('renders the highest-priority state regardless of insertion order', () => {
    const candidates = [
      status('thinking', '排队'),
      status('error', '失败'),
      status('generating', '生成中'),
      status('success', '完成'),
    ]

    expect(pickOrbStatus(candidates).mode).toBe('error')
    expect(pickOrbStatus([...candidates].reverse()).mode).toBe('error')
  })

  it('uses generating above thinking and thinking above success', () => {
    expect(pickOrbStatus([status('success', '完成'), status('thinking', '排队')]).mode).toBe(
      'thinking',
    )
    expect(pickOrbStatus([status('thinking', '排队'), status('generating', '生成中')]).mode).toBe(
      'generating',
    )
  })
})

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
