import type { StatsTrendPoint } from '../api/types'

export interface PulseCoordinate {
  x: number
  y: number
  value: number
  date: string
  index: number
}

export interface PulseGeometry {
  width?: number
  height?: number
  padX?: number
  padTop?: number
  padBottom?: number
}

const round = (value: number): number => Math.round(value * 100) / 100

/**
 * Map practice counts onto a padded 0–100 viewBox. The curve is smoothed with
 * cubic segments whose control points sit on the horizontal midpoint, so the
 * line passes through every data point without overshooting.
 */
export function buildPulseCoordinates(
  points: StatsTrendPoint[],
  geometry: PulseGeometry = {},
): PulseCoordinate[] {
  if (points.length === 0) return []

  const width = geometry.width ?? 100
  const height = geometry.height ?? 100
  const padX = geometry.padX ?? 4
  const padTop = geometry.padTop ?? 8
  const padBottom = geometry.padBottom ?? 8
  const values = points.map((point) => Math.max(0, point.practice_count))
  const max = Math.max(1, ...values)
  const step = points.length === 1 ? 0 : (width - padX * 2) / (points.length - 1)
  const usable = Math.max(0, height - padTop - padBottom)

  return points.map((point, index) => {
    const value = values[index]
    return {
      x: round(padX + step * index),
      y: round(height - padBottom - (value / max) * usable),
      value,
      date: point.date,
      index,
    }
  })
}

export function buildPulseLinePath(coords: PulseCoordinate[]): string {
  if (coords.length === 0) return ''
  if (coords.length === 1) return `M ${coords[0].x} ${coords[0].y}`

  const count = coords.length
  const gaps: number[] = []
  const slopes: number[] = []
  for (let index = 0; index < count - 1; index += 1) {
    const gap = coords[index + 1].x - coords[index].x
    gaps.push(gap)
    slopes.push(gap === 0 ? 0 : (coords[index + 1].y - coords[index].y) / gap)
  }

  const tangents: number[] = new Array(count).fill(0)
  for (let index = 0; index < count; index += 1) {
    if (index === 0) tangents[index] = slopes[0]
    else if (index === count - 1) tangents[index] = slopes[count - 2]
    else tangents[index] = (slopes[index - 1] + slopes[index]) / 2
  }

  // Fritsch–Carlson monotonicity filter: no overshoot between two data points.
  for (let index = 0; index < count - 1; index += 1) {
    if (slopes[index] === 0) {
      tangents[index] = 0
      tangents[index + 1] = 0
      continue
    }
    const alpha = tangents[index] / slopes[index]
    const beta = tangents[index + 1] / slopes[index]
    const magnitude = alpha * alpha + beta * beta
    if (magnitude > 9) {
      const scale = 3 / Math.sqrt(magnitude)
      tangents[index] = scale * alpha * slopes[index]
      tangents[index + 1] = scale * beta * slopes[index]
    }
  }

  let path = `M ${coords[0].x} ${coords[0].y}`
  for (let index = 0; index < count - 1; index += 1) {
    const gap = gaps[index]
    const start = coords[index]
    const end = coords[index + 1]
    const control1X = round(start.x + gap / 3)
    const control1Y = round(start.y + (tangents[index] * gap) / 3)
    const control2X = round(end.x - gap / 3)
    const control2Y = round(end.y - (tangents[index + 1] * gap) / 3)
    path += ` C ${control1X} ${control1Y} ${control2X} ${control2Y} ${end.x} ${end.y}`
  }

  return path
}

export function buildPulseTicks(maxValue: number): number[] {
  const max = Math.max(1, Math.floor(maxValue))
  const step = max <= 4 ? 1 : Math.ceil(max / 3)
  const ticks: number[] = []
  for (let value = 0; value <= max; value += step) ticks.push(value)
  if (ticks[ticks.length - 1] !== max) ticks.push(max)
  return ticks
}

export function buildPulseAreaPath(coords: PulseCoordinate[], height = 100): string {
  if (coords.length === 0) return ''

  const first = coords[0]
  const last = coords[coords.length - 1]
  return `${buildPulseLinePath(coords)} L ${last.x} ${height} L ${first.x} ${height} Z`
}
