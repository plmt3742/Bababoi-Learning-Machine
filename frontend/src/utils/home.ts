import type { Draft } from '../api/types'

/** Short, safe excerpt of a saved draft for the resume bar. */
export function draftSummary(draft: Draft | null): string {
  if (!draft) return '有未完成的录入草稿'

  const rawContent = draft.content.content_md
  if (typeof rawContent === 'string') {
    const compact = rawContent.replace(/\s+/g, ' ').trim()
    if (compact) return compact.length > 72 ? `${compact.slice(0, 72)}…` : compact
  }

  const rawSubject = draft.content.subject
  if (typeof rawSubject === 'string' && rawSubject.trim()) {
    return `${rawSubject.trim()} · 未完成的录入草稿`
  }

  return '有未完成的录入草稿'
}

export function sectionErrorText(error: { message: string; code: string } | null): string {
  if (!error) return ''
  return error.code ? `${error.message}（${error.code}）` : error.message
}
