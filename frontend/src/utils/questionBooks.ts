/**
 * 把错题按学科聚合成书架上的书本；key 与错题筛选的 subject 值保持一致。
 */
import type { QuestionListItem, SubjectSummary } from '../api/types'
import { parseApiTime } from './time'

export interface ShelfBook {
  key: string
  title: string
  sub: string
  count: number
  due: number
  mastered: number
  reviewing: number
  unmastered: number
  rate: number
  last: string
  cover: string
  accent: string
  ribbon: string
  latest: QuestionListItem | null
  system: boolean
}

interface SubjectMeta {
  key: string
  title: string
  sub: string
  cover: string
  accent: string
  ribbon: string
}

export const SUBJECT_BOOKS: SubjectMeta[] = [
  {
    key: '高等数学',
    title: '高等数学',
    sub: '导数 · 极值 · 积分',
    cover: '#dce8ff',
    accent: '#165dff',
    ribbon: '#165dff',
  },
  {
    key: '线性代数',
    title: '线性代数',
    sub: '矩阵 · 特征值',
    cover: '#e4e9ef',
    accent: '#414a57',
    ribbon: '#414a57',
  },
  {
    key: '概率论与数理统计',
    title: '概率论',
    sub: '条件概率 · 分布',
    cover: '#f7ead0',
    accent: '#8a5a00',
    ribbon: '#c99a3f',
  },
  {
    key: '大学物理',
    title: '大学物理',
    sub: '刚体 · 转动',
    cover: '#e2f0e7',
    accent: '#1b6e43',
    ribbon: '#3f8f63',
  },
  {
    key: '离散数学',
    title: '离散数学',
    sub: '集合 · 图论',
    cover: '#dce8ff',
    accent: '#165dff',
    ribbon: '#165dff',
  },
  {
    key: '复变函数',
    title: '复变函数',
    sub: '留数 · 积分',
    cover: '#e4e9ef',
    accent: '#414a57',
    ribbon: '#414a57',
  },
  {
    key: '数理统计',
    title: '数理统计',
    sub: '估计 · 检验',
    cover: '#f7ead0',
    accent: '#8a5a00',
    ribbon: '#c99a3f',
  },
]

const SYSTEM_BOOKS: Record<string, SubjectMeta> = {
  待分析: {
    key: '待分析',
    title: '待分析',
    sub: '等待 AI 分析',
    cover: '#e2f0e7',
    accent: '#1b6e43',
    ribbon: '#3f8f63',
  },
  待分类: {
    key: '待分类',
    title: '待分类',
    sub: '删除书目后暂存',
    cover: '#eef0f3',
    accent: '#5f6775',
    ribbon: '#b8bec8',
  },
}

const FALLBACK_COVERS = [
  { cover: '#dce8ff', accent: '#165dff', ribbon: '#165dff' },
  { cover: '#e4e9ef', accent: '#414a57', ribbon: '#414a57' },
  { cover: '#f7ead0', accent: '#8a5a00', ribbon: '#c99a3f' },
  { cover: '#e2f0e7', accent: '#1b6e43', ribbon: '#3f8f63' },
]

/** 已知学科用固定封面；系统里新出现的类目按名称稳定选一套配色。 */
function subjectMeta(subject: string): SubjectMeta {
  const system = SYSTEM_BOOKS[subject]
  if (system) return system
  const known = SUBJECT_BOOKS.find((entry) => entry.key === subject)
  if (known) return known
  let hash = 0
  for (const char of subject) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 4096
  const palette = FALLBACK_COVERS[hash % FALLBACK_COVERS.length] ?? FALLBACK_COVERS[0]!
  return { key: subject, title: subject, sub: '', ...palette }
}

function formatBookDate(iso: string | undefined): string {
  if (!iso) return '暂无错题'
  const date = parseApiTime(iso)
  if (Number.isNaN(date.getTime())) return '暂无错题'
  return `${date.getMonth() + 1}-${date.getDate()}`
}

function summarize(items: QuestionListItem[], meta: SubjectMeta): ShelfBook {
  const count = items.length
  const mastered = items.filter((item) => item.mastery_status === 'mastered').length
  const reviewing = items.filter((item) => item.mastery_status === 'reviewing').length
  const latest = items[0] ?? null
  return {
    key: meta.key,
    title: meta.title,
    sub: meta.sub,
    count,
    due: count - mastered,
    mastered,
    reviewing,
    unmastered: count - mastered - reviewing,
    rate: count ? Math.round((mastered / count) * 100) : 0,
    last: formatBookDate(latest?.created_at),
    cover: meta.cover,
    accent: meta.accent,
    ribbon: meta.ribbon,
    latest,
    system: false,
  }
}

export function buildShelfBooks(
  items: QuestionListItem[],
  total: number,
  subjects: SubjectSummary[] = [],
): ShelfBook[] {
  const allItems = items
  const allMastered = allItems.filter((item) => item.mastery_status === 'mastered').length
  const allReviewing = allItems.filter((item) => item.mastery_status === 'reviewing').length
  const allCount = Math.max(total, allItems.length)
  const all: ShelfBook = {
    key: 'all',
    title: '全部错题',
    sub: '按最近录入排序',
    count: allCount,
    due: allCount - allMastered,
    mastered: allMastered,
    reviewing: allReviewing,
    unmastered: allCount - allMastered - allReviewing,
    rate: allCount ? Math.round((allMastered / allCount) * 100) : 0,
    last: formatBookDate(allItems[0]?.created_at),
    cover: '#f7f8fa',
    accent: '#5f6775',
    ribbon: '#cfd3da',
    latest: allItems[0] ?? null,
    system: true,
  }

  const knownSystem = new Map(subjects.map((subject) => [subject.name, subject.system]))
  const names = [
    ...new Set([...items.map((item) => item.subject), ...subjects.map((subject) => subject.name)]),
  ].filter((name) => Boolean(name) && name !== '全部错题')
  const books = names
    .map((subject) => ({
      subject,
      book: summarize(
        items.filter((item) => item.subject === subject),
        subjectMeta(subject),
      ),
    }))
    .map((entry) => {
      entry.book.system =
        knownSystem.get(entry.subject) ?? (entry.subject === '待分析' || entry.subject === '待分类')
      return entry
    })
    .sort(
      (left, right) =>
        right.book.count - left.book.count ||
        left.subject.localeCompare(right.subject, 'zh-Hans-CN'),
    )
    .map((entry) => entry.book)

  return [all, ...books]
}
