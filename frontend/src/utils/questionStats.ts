import type { QuestionListItem } from '../api/types'
import type { ShelfBook } from './questionBooks'
import { parseApiTime } from './time'

export interface WeekBar {
  key: string
  label: string
  count: number
  height: string
}

export function buildWeekBars(items: QuestionListItem[], today = new Date()): WeekBar[] {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6)
  const counts = Array.from({ length: 7 }, () => 0)

  for (const item of items) {
    const date = parseApiTime(item.created_at)
    if (Number.isNaN(date.getTime())) continue
    const day = new Date(date.getFullYear(), date.getMonth(), date.getDate())
    const index = Math.round((day.getTime() - start.getTime()) / 86_400_000)
    if (index >= 0 && index < 7) counts[index] = (counts[index] ?? 0) + 1
  }

  const peak = Math.max(1, ...counts)
  return counts.map((count, index) => {
    const date = new Date(start.getTime() + index * 86_400_000)
    return {
      key: `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`,
      label: String(date.getDate()).padStart(2, '0'),
      count,
      height: `${Math.max(4, Math.round((count / peak) * 30))}px`,
    }
  })
}

export interface WeekDayDetail {
  total: number
  subjects: Array<{ subject: string; count: number }>
  otherSubjects: number
  latestMinute: number | null
}

export function weekDayDetail(items: QuestionListItem[], key: string): WeekDayDetail {
  const [year, month, day] = key.split('-').map(Number)
  const subjects = new Map<string, number>()
  let total = 0
  let latestMinute: number | null = null

  for (const item of items) {
    const date = parseApiTime(item.created_at)
    if (Number.isNaN(date.getTime())) continue
    if (date.getFullYear() !== year || date.getMonth() + 1 !== month || date.getDate() !== day) {
      continue
    }
    total += 1
    const subject = item.subject?.trim() || '未归类'
    subjects.set(subject, (subjects.get(subject) ?? 0) + 1)
    const minute = date.getHours() * 60 + date.getMinutes()
    latestMinute = latestMinute === null ? minute : Math.max(latestMinute, minute)
  }

  const sorted = [...subjects.entries()].sort((a, b) => b[1] - a[1])
  return {
    total,
    subjects: sorted.slice(0, 3).map(([subject, count]) => ({ subject, count })),
    otherSubjects: Math.max(0, sorted.length - 3),
    latestMinute,
  }
}

export function pickWeakestBook(books: ShelfBook[]): ShelfBook | null {
  const candidates = books.filter(
    (book) => book.key !== 'all' && book.key !== '待分析' && book.count > 0,
  )
  if (!candidates.length) return null
  return [...candidates].sort((a, b) => a.rate - b.rate || b.count - a.count)[0] ?? null
}

export function masterySegments(book: ShelfBook): {
  mastered: string
  reviewing: string
  unmastered: string
} {
  const total = book.count || 1
  return {
    mastered: `${(book.mastered / total) * 100}%`,
    reviewing: `${(book.reviewing / total) * 100}%`,
    unmastered: `${(book.unmastered / total) * 100}%`,
  }
}
