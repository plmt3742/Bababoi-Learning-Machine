const FENCE = /```[\s\S]*?```/g
const DISPLAY_MATH = /\$\$([\s\S]*?)\$\$/g
const INLINE_MATH = /\$([^$]+)\$/g

export function plainText(source: string | null | undefined): string {
  if (!source) return ''
  return source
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
}
