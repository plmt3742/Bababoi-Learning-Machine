import { describe, expect, it } from 'vitest'
import type { ImageExtractionResult, Question } from '../src/api/types'
import {
  canSelectImageItem,
  createImageItemDrafts,
  firstDetectedSubject,
  imageItemLockHint,
  isImageItemEdited,
  toImageQuestionPayload,
  toggleImageSelection,
  visibleImageItemWarnings,
} from '../src/utils/imageIntake'

const extraction: ImageExtractionResult = {
  image_path: 'uploads/1/mock.jpg',
  warnings: ['第 3 题仅部分可见'],
  questions: [
    {
      index: 1,
      content_md: '求极值。',
      question_type: 'solve',
      subject: '高等数学',
      difficulty: 'medium',
      options: null,
      blanks: null,
      has_figure: false,
      warnings: [],
      incomplete: false,
    },
    {
      index: 2,
      content_md: '填空 ___。',
      question_type: 'blank',
      subject: null,
      difficulty: null,
      options: null,
      blanks: null,
      has_figure: false,
      warnings: ['空位答案缺失'],
      incomplete: true,
    },
  ],
}

describe('image intake helpers', () => {
  it('normalizes nullable extraction fields', () => {
    const drafts = createImageItemDrafts(extraction)
    expect(drafts).toHaveLength(2)
    expect(drafts[1].options).toEqual([])
    expect(drafts[1].blanks).toEqual([])
    expect(drafts[1].selected).toBe(false)
    expect(firstDetectedSubject(extraction)).toBe('高等数学')
  })

  it('keeps incomplete items locked until the stem or structure is repaired', () => {
    const item = createImageItemDrafts(extraction)[1]
    expect(canSelectImageItem(item)).toBe(false)

    const edited = { ...item, content_md: '填空 ___（已补全）。' }
    expect(isImageItemEdited(edited)).toBe(true)
    expect(canSelectImageItem(edited)).toBe(true)
  })

  it('locks an item once it has been saved so retry cannot duplicate it', () => {
    const item = createImageItemDrafts(extraction)[0]
    expect(canSelectImageItem(item)).toBe(true)

    const saved = { ...item, savedQuestion: { id: 1 } as Question }
    expect(canSelectImageItem(saved)).toBe(false)
  })

  it('keeps an incomplete item locked when its valid structure was never edited', () => {
    const item = {
      ...createImageItemDrafts(extraction)[1],
      blanks: [{ answer_md: '42' }],
    }
    expect(canSelectImageItem(item)).toBe(false)
    expect(canSelectImageItem({ ...item, structureEdited: true })).toBe(true)
  })

  it('hides the missing-answer warning once the blank structure is complete', () => {
    const item = {
      ...createImageItemDrafts(extraction)[1],
      structureEdited: true,
    }
    expect(visibleImageItemWarnings(item)).toContain('空位答案缺失')

    const filled = { ...item, blanks: [{ answer_md: '42' }] }
    expect(visibleImageItemWarnings(filled)).toEqual([])
  })

  it('asks the user to fill missing answers or confirm a complete blank structure', () => {
    const unfilled = {
      ...createImageItemDrafts(extraction)[1],
      blanks: [{ answer_md: '' }],
    }
    expect(imageItemLockHint(unfilled)).toContain('还有 1 个空位答案待补全')

    const filled = { ...unfilled, blanks: [{ answer_md: '42' }] }
    expect(imageItemLockHint(filled)).toContain('修改任一空位答案')
    expect(imageItemLockHint(filled)).not.toContain('补全空位答案')
  })

  it('unlocks an incomplete item after switching to blank and filling answers', () => {
    const solveItem = {
      ...createImageItemDrafts(extraction)[1],
      question_type: 'solve' as const,
      blanks: [],
    }
    expect(canSelectImageItem(solveItem)).toBe(false)

    const blankWithoutAnswers = {
      ...solveItem,
      question_type: 'blank' as const,
      structureEdited: true,
    }
    expect(canSelectImageItem(blankWithoutAnswers)).toBe(false)

    const blankWithAnswer = {
      ...blankWithoutAnswers,
      blanks: [{ answer_md: '42' }],
    }
    expect(isImageItemEdited(blankWithAnswer)).toBe(false)
    expect(canSelectImageItem(blankWithAnswer)).toBe(true)
  })

  it('builds a solve payload without options or blanks', () => {
    const item = createImageItemDrafts(extraction)[0]
    const payload = toImageQuestionPayload(item, '高等数学', 'uploads/1/mock.jpg')
    expect(payload.question_type).toBe('solve')
    expect(payload.options).toBeUndefined()
    expect(payload.blanks).toBeUndefined()
    expect(payload.image_path).toBe('uploads/1/mock.jpg')
  })

  it('keeps every selected question without a 3-question cap', () => {
    let selected: number[] = []
    for (const questionId of [101, 102, 103, 104, 105]) {
      selected = toggleImageSelection(selected, questionId, true)
    }

    expect(selected).toEqual([101, 102, 103, 104, 105])

    selected = toggleImageSelection(selected, 103, false)
    expect(selected).toEqual([101, 102, 104, 105])

    expect(toggleImageSelection(selected, 101, true)).toEqual([101, 102, 104, 105])
  })
})
