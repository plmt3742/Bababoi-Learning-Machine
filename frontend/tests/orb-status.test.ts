import { describe, expect, it } from 'vitest'
import { pickOrbStatus } from '../src/composables/useOrbStatus'
import type { OrbStatus } from '../src/composables/useOrbStatus'

function status(mode: OrbStatus['mode'], label: string): OrbStatus {
  return { mode, label, description: label, progress: null }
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
