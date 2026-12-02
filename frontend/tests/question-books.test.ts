import { describe, expect, it } from 'vitest'
import type { QuestionListItem } from '../src/api/types'
import { buildShelfBooks } from '../src/utils/questionBooks'

function item(overrides: Partial<QuestionListItem>): QuestionListItem {
  return {
    id: 1,
    subject: '高等数学',
    question_type: 'solve',
    excerpt: '',
    mastery_status: 'unmastered',
    tags: [],
    created_at: '2026-11-30T10:00:00Z',
    ...overrides,
  }
}

describe('buildShelfBooks', () => {
  it('没有错题时只有全部错题，不生成占位学科', () => {
    const books = buildShelfBooks([], 0)

    expect(books.map((book) => book.key)).toEqual(['all'])
  })

  it('按错题里真实出现的学科分组，错题多的排在前面', () => {
    const books = buildShelfBooks(
      [
        item({ id: 1, subject: '高等数学' }),
        item({ id: 2, subject: '高等数学' }),
        item({ id: 3, subject: '线性代数' }),
        item({ id: 4, subject: '离散数学' }),
        item({ id: 5, subject: '离散数学' }),
        item({ id: 6, subject: '离散数学' }),
      ],
      6,
    )

    expect(books.map((book) => book.key)).toEqual(['all', '离散数学', '高等数学', '线性代数'])
    expect(books.find((book) => book.key === '离散数学')?.count).toBe(3)
  })

  it('已知学科沿用固定封面，新类目用名称兜底并稳定取色', () => {
    const items = [
      item({ id: 1, subject: '概率论与数理统计' }),
      item({ id: 2, subject: '数据结构' }),
    ]
    const first = buildShelfBooks(items, 2)
    const second = buildShelfBooks(items, 2)

    const statistics = first.find((book) => book.key === '概率论与数理统计')
    const unknown = first.find((book) => book.key === '数据结构')

    expect(statistics?.title).toBe('概率论')
    expect(unknown?.title).toBe('数据结构')
    expect(unknown?.sub).toBe('')
    expect(unknown?.cover).toMatch(/^#[0-9a-f]{6}$/i)
    expect(unknown?.cover).toBe(second.find((book) => book.key === '数据结构')?.cover)
  })

  it('keeps empty directory subjects as books and flags system books', () => {
    const books = buildShelfBooks([], 0, [
      { name: '数据结构', question_count: 0, system: false },
      { name: '待分类', question_count: 0, system: true },
    ])

    expect(books.find((book) => book.key === '数据结构')?.count).toBe(0)
    expect(books.find((book) => book.key === '数据结构')?.system).toBe(false)
    expect(books.find((book) => book.key === '待分类')?.system).toBe(true)
  })

  it('marks 待分析 from the items as a system book', () => {
    const books = buildShelfBooks([item({ id: 1, subject: '待分析' })], 1)

    expect(books.find((book) => book.key === '待分析')?.system).toBe(true)
  })

  it('summarizes mastery and due count per subject', () => {
    const books = buildShelfBooks(
      [
        item({ id: 1, subject: '高等数学', mastery_status: 'mastered' }),
        item({ id: 2, subject: '高等数学', mastery_status: 'reviewing' }),
        item({ id: 3, subject: '线性代数', mastery_status: 'unmastered' }),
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
      sub: '导数 · 极值 · 积分',
    })
    expect(math?.latest?.id).toBe(1)
    expect(linear).toMatchObject({
      count: 1,
      mastered: 0,
      reviewing: 0,
      unmastered: 1,
      due: 1,
      rate: 0,
    })
    expect(linear?.latest?.id).toBe(3)
  })
})
