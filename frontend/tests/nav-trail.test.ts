import { describe, expect, it } from 'vitest'
import { buildQuestionTrailCrumbs } from '../src/composables/useNavTrail'

const question = {
  id: 12,
  subject: '概率论',
  content_md: '求函数 $f(x)=x^2-4x+1$ 的最小值，并写出取得最小值时 $x$ 的值。',
}

describe('buildQuestionTrailCrumbs', () => {
  it('links the book level back to its filtered shelf', () => {
    const [book] = buildQuestionTrailCrumbs(question, { currentQuestion: true })

    expect(book).toMatchObject({
      key: 'book',
      label: '概率论',
      to: { name: 'questions', query: { subject: '概率论' } },
    })
  })

  it('uses a short stem preview and marks the current question', () => {
    const [, stem] = buildQuestionTrailCrumbs(question, { currentQuestion: true })

    expect(stem.label.startsWith('求函数 f(x)=x2-4x+1')).toBe(true)
    expect(stem.label.endsWith('…')).toBe(true)
    expect(stem.title).toBe('求函数 f(x)=x2-4x+1 的最小值，并写出取得最小值时 x 的值。')
    expect(stem.current).toBe(true)
    expect(stem.to).toBeUndefined()
  })

  it('can turn the question level into the way back from practice', () => {
    const [, stem] = buildQuestionTrailCrumbs(question, { questionTo: '/questions/12' })

    expect(stem.to).toBe('/questions/12')
    expect(stem.current).toBe(false)
  })

  it('falls back to a readable book name when the subject is blank', () => {
    const [book] = buildQuestionTrailCrumbs({ ...question, subject: '  ' })

    expect(book.label).toBe('待分类')
    expect(book.to).toEqual({ name: 'questions' })
  })
})
