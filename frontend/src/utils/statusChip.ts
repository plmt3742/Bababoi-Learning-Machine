import type { MasteryStatus } from '../api/types'
import type { SegmentGroupStatus, SegmentStatus } from './segments'

/**
 * 状态标记的统一语法：细描边 + 每态一个字形。
 *
 * 掌握度与任务态共用一套字形（空环＝未开始、半圆＝进行中、对勾＝完成、叉＝失败），
 * 文字由各页面自己决定；这个模块只负责色调、字形和是否呼吸。
 */
export type StatusChipTone = 'danger' | 'warning' | 'success' | 'primary' | 'neutral' | 'muted'

export type StatusChipMark = 'ring' | 'half' | 'check' | 'cross' | 'dot'

export interface StatusChipSpec {
  tone: StatusChipTone
  mark: StatusChipMark
  pulse: boolean
}

export interface StatusChipState extends StatusChipSpec {
  label: string
}

type ChipStatus = MasteryStatus | SegmentStatus | SegmentGroupStatus

const STATUS_CHIP_SPECS: Record<ChipStatus, StatusChipSpec> = {
  unmastered: { tone: 'danger', mark: 'ring', pulse: false },
  reviewing: { tone: 'warning', mark: 'half', pulse: false },
  mastered: { tone: 'success', mark: 'check', pulse: false },

  waiting: { tone: 'neutral', mark: 'ring', pulse: false },
  queued: { tone: 'neutral', mark: 'ring', pulse: false },
  running: { tone: 'primary', mark: 'dot', pulse: true },
  done: { tone: 'success', mark: 'check', pulse: false },
  failed: { tone: 'danger', mark: 'cross', pulse: false },
  canceled: { tone: 'muted', mark: 'ring', pulse: false },
  'partial-failed': { tone: 'warning', mark: 'half', pulse: false },
  'partial-canceled': { tone: 'muted', mark: 'half', pulse: false },
}

export function statusChipSpec(status: ChipStatus): StatusChipSpec {
  return STATUS_CHIP_SPECS[status]
}
