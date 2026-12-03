import { computed, ref } from 'vue'
import type { RouteLocationRaw } from 'vue-router'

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

function previewStem(contentMd: string, limit: number): string {
  const plain = contentMd
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\$\$([\s\S]*?)\$\$/g, ' $1 ')
    .replace(/\$([^$]+)\$/g, ' $1 ')
    .replace(/\\begin\{[^}]+\}/g, ' ')
    .replace(/\\end\{[^}]+\}/g, ' ')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[{}^$]/g, '')
    .replace(/&/g, ' ')
    .replaceAll('\\\\', ' ')
    .replace(/[*#>~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

  if (!plain || !/[\p{L}\p{N}]/u.test(plain)) return '题干待补全'
  return plain.length > limit ? `${plain.slice(0, limit)}…` : plain
}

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
  const readable = previewStem(question.content_md, 80)
  const label = previewStem(question.content_md, options.limit ?? 18)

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
