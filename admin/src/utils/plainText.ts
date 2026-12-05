const FENCE = /```[\s\S]*?```/g
const DISPLAY_MATH = /\$\$([\s\S]*?)\$\$/g
const INLINE_MATH = /\$([^$]+)\$/g

export function plainText(source: string | null | undefined): string {
  if (!source) return ''
  const flat = source
    .replace(FENCE, ' ')
    .replace(DISPLAY_MATH, ' $1 ')
    .replace(INLINE_MATH, ' $1 ')
    .replace(/\\begin\{[^}]+\}/g, ' ')
    .replace(/\\end\{[^}]+\}/g, ' ')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[{}^$]/g, '')
    .replace(/&/g, ' ')
    .replaceAll('\\\\', ' ')
    .replace(/[*#>~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (flat) return flat
  // 纯符号/纯公式的字符串会被洗成空：给一个可读占位，表格不出现空白单元格。
  return source.trim() ? '（内容含公式，请打开详情查看）' : ''
}
