/**
 * Markdown + KaTeX pipeline, copied from frontend/src/utils/markdown.ts so the
 * admin console renders the same HTML for the same source. Keep both in sync.
 *
 * Order matters: extract math before markdown parsing so `$...$` never gets
 * mangled by emphasis/link rules, then render markdown with raw HTML disabled,
 * inject KaTeX output, and sanitize the final HTML with DOMPurify.
 */
import DOMPurify from 'dompurify'
import katex from 'katex'
import MarkdownIt from 'markdown-it'
import { findClosingDelimiter, wrapBareLatex } from './latex'
import { mathPlaceholder } from './mathPlaceholder'

interface MathItem {
  placeholder: string
  tex: string
  display: boolean
}

interface ExtractedMarkdown {
  text: string
  math: MathItem[]
}

const markdown = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
  typographer: false,
})

markdown.renderer.rules.link_open = (tokens, index, options, _env, self) => {
  const token = tokens[index]
  const href = token.attrGet('href')

  if (typeof href === 'string' && /^https?:\/\//i.test(href)) {
    token.attrSet('target', '_blank')
    token.attrSet('rel', 'noopener noreferrer')
  }

  return self.renderToken(tokens, index, options)
}

// 学生内容里的远程图片不在管理端自动加载：管理员打开详情就会向任意外部地址
// 发请求（泄露 IP/Origin，可能盲打内网）。先以文字占位，待受保护的 admin
// 图片端点上线后再恢复渲染。
markdown.renderer.rules.image = (tokens, index) => {
  const alt = tokens[index].content || '未命名图片'
  return `<span class="md-image-placeholder">[图片：${escapeHtml(alt)}]</span>`
}

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName !== 'A') return

  node.setAttribute('rel', 'noopener noreferrer')
  if (node.getAttribute('href')?.startsWith('http')) {
    node.setAttribute('target', '_blank')
  }
})

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function extractMath(source: string): ExtractedMarkdown {
  let text = ''
  const math: MathItem[] = []
  let index = 0

  while (index < source.length) {
    const char = source[index]

    if (char === '\\') {
      text += source.slice(index, index + 2)
      index += 2
      continue
    }

    if (char !== '$') {
      text += char
      index += 1
      continue
    }

    const display = source[index + 1] === '$'
    const delimiter = display ? '$$' : '$'
    const contentStart = index + delimiter.length
    const closingIndex = findClosingDelimiter(source, contentStart, delimiter, display)

    if (closingIndex === -1) {
      text += char
      index += 1
      continue
    }

    const tex = source.slice(contentStart, closingIndex).trim()

    if (!tex) {
      text += char
      index += 1
      continue
    }

    // 行内公式里出现换行（分段函数、矩阵）时也要渲染；丢掉这些片段只会把
    // 整段 LaTeX 源码原样漏到页面上。
    const placeholder = mathPlaceholder(math.length)
    math.push({ placeholder, tex, display })
    text += display ? `\n\n${placeholder}\n\n` : placeholder
    index = closingIndex + delimiter.length
  }

  return { text, math }
}

function renderTex(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex, {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
      output: 'htmlAndMathml',
      errorColor: 'var(--adm-red)',
    })
  } catch {
    // KaTeX with throwOnError=false normally never throws; this is belt and
    // braces so a rendering bug can still show the readable source.
    return `<code class="md-math-fallback">${escapeHtml(tex)}</code>`
  }
}

function injectMath(html: string, math: MathItem[]): string {
  let result = html

  for (const item of math) {
    const rendered = renderTex(item.tex, item.display)

    if (!item.display) {
      result = result
        .split(item.placeholder)
        .join(`<span class="md-math-inline">${rendered}</span>`)
      continue
    }

    const blockHtml = `<div class="md-math-block">${rendered}</div>`
    const paragraphPattern = new RegExp(`<p>\\s*${item.placeholder}\\s*</p>`)

    if (paragraphPattern.test(result)) {
      result = result.replace(paragraphPattern, blockHtml)
    } else {
      result = result
        .split(item.placeholder)
        .join(`<span class="md-math-inline md-math-display">${rendered}</span>`)
    }
  }

  return result
}

export function renderMarkdown(source: string): string {
  if (!source.trim()) return ''

  const { text, math } = extractMath(wrapBareLatex(source))
  const html = injectMath(markdown.render(text), math)

  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true, mathMl: true, svg: true, svgFilters: true },
    ADD_ATTR: ['target', 'rel', 'xmlns'],
  })
}
