import { describe, expect, it } from 'vitest'
import type { StatsTrendPoint } from '../src/api/types'
import {
  buildPulseAreaPath,
  buildPulseCoordinates,
  buildPulseLinePath,
  buildPulseTicks,
} from '../src/utils/pulse'

function points(counts: number[]): StatsTrendPoint[] {
  return counts.map((count, index) => ({
    date: `2026-11-${String(22 + index).padStart(2, '0')}`,
    practice_count: count,
    correct_count: 0,
  }))
}

describe('buildPulseCoordinates', () => {
  it('spreads seven points across the padded width and scales by the max', () => {
    const coords = buildPulseCoordinates(points([2, 1, 3, 0, 4, 2, 0]))

    expect(coords).toHaveLength(7)
    expect(coords[0].x).toBe(4)
    expect(coords[6].x).toBe(96)
    expect(coords[4].y).toBe(8)
    expect(coords[3].y).toBe(92)
    expect(coords.every((coord, index) => index === 0 || coord.x > coords[index - 1].x)).toBe(
      true,
    )
  })

  it('flattens an all-zero series at the baseline', () => {
    const coords = buildPulseCoordinates(points([0, 0, 0, 0, 0, 0, 0]))
    expect(coords.every((coord) => coord.y === 92)).toBe(true)
  })

  it('clamps negative practice counts to zero', () => {
    const coords = buildPulseCoordinates(points([-3, 1]))
    expect(coords[0].value).toBe(0)
    expect(coords[0].y).toBe(92)
    expect(coords[1].y).toBe(8)
  })

  it('returns no coordinates for an empty series', () => {
    expect(buildPulseCoordinates([])).toEqual([])
  })

  it('keeps a single point on the left edge', () => {
    const coords = buildPulseCoordinates(points([3]))
    expect(coords).toHaveLength(1)
    expect(coords[0].x).toBe(4)
    expect(coords[0].y).toBe(8)
  })
})

describe('buildPulseLinePath', () => {
  it('creates one cubic segment per gap', () => {
    const path = buildPulseLinePath(buildPulseCoordinates(points([1, 2, 3])))
    expect(path.startsWith('M ')).toBe(true)
    expect(path.match(/ C /g)).toHaveLength(2)
  })

  it('returns an empty path without coordinates', () => {
    expect(buildPulseLinePath([])).toBe('')
  })

  it('keeps every curve control point inside the data range', () => {
    const coords = buildPulseCoordinates(points([1, 2, 1]))
    const path = buildPulseLinePath(coords)
    const numbers = (path.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)
    const yValues = numbers.filter((_, index) => index % 2 === 1)
    const ys = coords.map((coord) => coord.y)

    expect(Math.min(...yValues)).toBeGreaterThanOrEqual(Math.min(...ys) - 0.01)
    expect(Math.max(...yValues)).toBeLessThanOrEqual(Math.max(...ys) + 0.01)
  })
})

describe('buildPulseTicks', () => {
  it('gives integer ticks for small daily counts', () => {
    expect(buildPulseTicks(3)).toEqual([0, 1, 2, 3])
  })

  it('thins out ticks for larger daily counts', () => {
    expect(buildPulseTicks(5)).toEqual([0, 2, 4, 5])
  })

  it('always starts at zero and includes the maximum', () => {
    expect(buildPulseTicks(0)).toEqual([0, 1])
    expect(buildPulseTicks(1)).toEqual([0, 1])
  })
})

describe('buildPulseAreaPath', () => {
  it('closes the curve down to the baseline', () => {
    const path = buildPulseAreaPath(buildPulseCoordinates(points([1, 2, 3])))
    expect(path.endsWith('L 4 100 Z')).toBe(true)
  })

  it('returns an empty area without coordinates', () => {
    expect(buildPulseAreaPath([])).toBe('')
  })
})
