import { describe, expect, it } from 'vitest'
import type { QuestionListItem } from '../src/api/types'
import { buildShelfBooks } from '../src/utils/questionBooks'

function item(overrides: Partial<QuestionListItem>): QuestionListItem {
  return {
    id: 1,
    subject: '高等数学',
    chapter: null,
    question_type: 'solve',
    excerpt: '',
    mastery_status: 'unmastered',
    tags: [],
    created_at: '2026-11-30T10:00:00Z',
    ...overrides,
  }
}

describe('buildShelfBooks', () => {
  it('keeps the all book first and groups subjects in a stable order', () => {
    const books = buildShelfBooks([], 0)

    expect(books.map((book) => book.key)).toEqual([
      'all',
      '高等数学',
      '线性代数',
      '概率论与数理统计',
      '大学物理',
      '离散数学',
      '复变函数',
      '数理统计',
    ])
  })

  it('summarizes mastery, due count and the latest chapter per subject', () => {
    const books = buildShelfBooks(
      [
        item({ id: 1, subject: '高等数学', chapter: '导数与极值', mastery_status: 'mastered' }),
        item({ id: 2, subject: '高等数学', chapter: '积分', mastery_status: 'reviewing' }),
        item({ id: 3, subject: '线性代数', chapter: '特征值', mastery_status: 'unmastered' }),
      ],
      18,
    )

    const all = books[0]
    const math = books.find((book) => book.key === '高等数学')
    const linear = books.find((book) => book.key === '线性代数')

    expect(all.count).toBe(18)
    expect(all.mastered).toBe(1)
    expect(all.due).toBe(17)
    expect(all.latest?.id).toBe(1)
    expect(math).toMatchObject({
      count: 2,
      mastered: 1,
      reviewing: 1,
      unmastered: 0,
      due: 1,
      rate: 50,
      sub: '导数与极值',
    })
    expect(math?.latest?.id).toBe(1)
    expect(linear).toMatchObject({ count: 1, mastered: 0, reviewing: 0, unmastered: 1, due: 1, rate: 0 })
    expect(linear?.latest?.id).toBe(3)
  })
})
