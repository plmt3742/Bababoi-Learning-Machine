import { computed, ref } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { questionTextPreview } from '../utils/question'

export interface NavTrailCrumb {
  key: string
  label: string
  title?: string
  to?: RouteLocationRaw
  current?: boolean
}

export interface QuestionTrailSource {
  id: number
  subject: string
  content_md: string
}

const trail = ref<NavTrailCrumb[]>([])

export function setNavTrail(crumbs: NavTrailCrumb[]): void {
  trail.value = crumbs
}

export function clearNavTrail(): void {
  if (trail.value.length > 0) trail.value = []
}

export const navTrail = computed(() => trail.value)

export function buildQuestionTrailCrumbs(
  question: QuestionTrailSource,
  options: {
    currentQuestion?: boolean
    questionTo?: RouteLocationRaw
    limit?: number
  } = {},
): NavTrailCrumb[] {
  const rawBook = question.subject.trim()
  const book = rawBook || '待分类'
  const readable = questionTextPreview(question.content_md, 80)
  const label = questionTextPreview(question.content_md, options.limit ?? 18)

  return [
    {
      key: 'book',
      label: book,
      title: `错题本：${book}`,
      to: rawBook
        ? { name: 'questions', query: { subject: rawBook } }
        : { name: 'questions' },
    },
    {
      key: 'question',
      label,
      title: readable,
      to: options.questionTo,
      current: options.currentQuestion ?? false,
    },
  ]
}
