export const MATH_PLACEHOLDER_PREFIX = 'BABABOIMATHPLACEHOLDER'

/**
 * 定宽索引 + 尾哨兵。单纯的 `PREFIX + 序号` 会让 `...1` 命中 `...10` 的前缀，
 * 第 10 个以后的公式会被 `split/join` 拆坏（#154 review）。
 */
export function mathPlaceholder(index: number): string {
  return `${MATH_PLACEHOLDER_PREFIX}${String(index).padStart(4, '0')}END`
}
