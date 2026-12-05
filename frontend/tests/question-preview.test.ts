import { describe, expect, it } from 'vitest'
import { questionTextPreview } from '../src/utils/question'

describe('questionTextPreview', () => {
  it('keeps plain prose readable', () => {
    expect(questionTextPreview('求函数 f(x)=x^2-4x+1 的最小值。')).toBe(
      '求函数 f(x)=x2-4x+1 的最小值。',
    )
  })

  it('unwraps inline math and removes latex commands', () => {
    expect(questionTextPreview(String.raw`曲线 $y=2x^3-6x$ 在 $x=1$ 处的切线斜率为 ___。`)).toBe(
      '曲线 y=2x3-6x 在 x=1 处的切线斜率为 ___。',
    )
  })

  it('keeps matrix cell contents instead of leaking raw latex', () => {
    expect(
      questionTextPreview(
        String.raw`设 $A=\begin{pmatrix}2&1\\1&2\end{pmatrix}$，求特征值。`,
      ),
    ).toBe('设 A= 2 1 1 2 ，求特征值。')
  })

  it('treats a pure matrix as readable math', () => {
    expect(questionTextPreview(String.raw`$\begin{pmatrix}1&0\\0&1\end{pmatrix}$`)).toBe('1 0 0 1')
  })

  it('falls back when the stem has no readable text', () => {
    expect(questionTextPreview(String.raw`$\left( \right)$`)).toBe('题干待补全')
    expect(questionTextPreview(String.raw`$\left\right$`)).toBe('题干待补全')
    expect(questionTextPreview('   ')).toBe('题干待补全')
  })

  it('truncates with an ellipsis at the requested limit', () => {
    const preview = questionTextPreview('一二三四五六七八九十', 6)
    expect(preview).toBe('一二三四五六…')
  })
})
