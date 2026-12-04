import { describe, expect, it } from 'vitest'

import { mathPlaceholder } from '../src/utils/mathPlaceholder'

describe('mathPlaceholder', () => {
  it('never makes one placeholder a prefix of another', () => {
    const placeholders = Array.from({ length: 12 }, (_, index) => mathPlaceholder(index))

    for (let left = 0; left < placeholders.length; left += 1) {
      for (let right = 0; right < placeholders.length; right += 1) {
        if (left === right) continue
        expect(placeholders[right].startsWith(placeholders[left])).toBe(false)
      }
    }
  })

  it('replaces every formula exactly once', () => {
    const items = Array.from({ length: 11 }, (_, index) => ({
      placeholder: mathPlaceholder(index),
      html: `[${index + 1}]`,
    }))

    let text = items.map((item) => item.placeholder).join(' ')
    for (const item of items) {
      text = text.split(item.placeholder).join(item.html)
    }

    expect(text).toBe(items.map((item) => item.html).join(' '))
  })
})
