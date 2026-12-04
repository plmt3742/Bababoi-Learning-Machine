<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import katex from 'katex'
import MathInserter from './MathInserter.vue'

interface MathSeg {
  start: number
  end: number
  source: string
  display: boolean
}

const HINT_RULES: Array<{ pattern: RegExp; text: string }> = [
  { pattern: /\\sqrt\[/, text: 'n 次根：[] 里填根指数，{} 里填被开方数' },
  { pattern: /\\sqrt/, text: '根号：在 \\sqrt{ } 的花括号里填被开方数' },
  {
    pattern: /\\operatorname\{rank\}/,
    text: '秩：在 rank 后面写矩阵名，如 \\operatorname{rank} A',
  },
  { pattern: /\\frac\{\\partial\^2/, text: '二阶偏导：分子填被求导的函数' },
  { pattern: /\\frac\{\\partial/, text: '偏导：分子填被求导的函数' },
  { pattern: /\\frac\{\\mathrm\{d\}/, text: '导数：分子填被求导的函数，分母写自变量' },
  { pattern: /\\frac/, text: '分式：第一个 {} 是分子，第二个 {} 是分母' },
  { pattern: /\\int|\\iint|\\iiint|\\oint/, text: '积分：_{ } 下限，^{ } 上限，后面写被积函数' },
  { pattern: /\\sum|\\prod/, text: '求和/连乘：_{ } 起始，^{ } 终止，后面写通项' },
  { pattern: /\\lim/, text: '极限：_{ } 里写趋近条件' },
  { pattern: /cases/, text: '分段函数：每行写成「值, & 条件」，行间用 \\\\ 分隔' },
  { pattern: /vmatrix/, text: '行列式：& 分列，\\\\ 换行' },
  { pattern: /pmatrix|matrix/, text: '矩阵：& 分列，\\\\ 换行' },
  { pattern: /\\left\|/, text: '绝对值：两条竖线之间填表达式' },
  { pattern: /\\lVert/, text: '范数：两条竖线之间填向量，如 \\lVert x \\rVert' },
  { pattern: /\\left\(/, text: '自适应括号：括号里填内容，高度会随内容变化' },
  { pattern: /\^\{T\}/, text: '转置：在 ^{T} 前面写矩阵，如 A^{T}' },
  { pattern: /\^\{-1\}/, text: '逆矩阵：在 ^{-1} 前面写矩阵，如 A^{-1}' },
  {
    pattern: /\\binom/,
    text: '组合：第一个花括号写总数，第二个写选取个数，如 \\binom{n}{k}',
  },
  { pattern: /A_\{n\}\^\{/, text: '排列：上标填选取个数，如 A_{n}^{k}' },
  { pattern: /\\overline/, text: '上划线：花括号里填底数，如 \\overline{A}' },
  { pattern: /\\bar/, text: '平均值：花括号里填变量，如 \\bar{x}' },
  { pattern: /\\vec/, text: '向量：花括号里填字母，如 \\vec{a}' },
  { pattern: /\\hat/, text: '单位矢量：花括号里填字母，如 \\hat{e}' },
  { pattern: /\\mathrm\{d\}/, text: '微分：d 后面写变量，如 \\mathrm{d}x' },
  { pattern: /\\Delta/, text: '增量：符号后面写变化量，如 \\Delta x' },
  { pattern: /\\nabla/, text: '梯度：符号后面写函数，如 \\nabla f' },
  { pattern: /\\sim/, text: '服从分布：后面写分布，如 X \\sim N(0,1)' },
  { pattern: /\\mid/, text: '条件概率：竖线后面填条件，如 P(A \\mid B)' },
  { pattern: /\\circ/, text: '度：在 ^{\\circ} 前面写角度，如 30^{\\circ}' },
  { pattern: /N\(\\mu/, text: '正态分布：括号里依次写均值与方差，如 N(0,1)' },
  { pattern: /E\(/, text: '期望：括号里填随机变量，如 E(X)' },
  { pattern: /^\s*E\s*$/, text: '单位矩阵：直接用大写 E 表示' },
  { pattern: /D\(/, text: '方差：括号里填随机变量，如 D(X)' },
  { pattern: /x_\{/, text: '下标：花括号里填下标' },
  { pattern: /x\^\{/, text: '上标：花括号里填指数' },
  { pattern: /\\varphi/, text: '密度函数：\\varphi 常表示概率密度，如 \\varphi(x)' },
  {
    pattern:
      /\\(alpha|beta|gamma|delta|varepsilon|theta|lambda|mu|pi|rho|sigma|varphi|phi|omega|Gamma|Delta|Theta|Lambda|Sigma|Phi|Omega)/,
    text: '希腊字母：直接写在 $...$ 之间即可',
  },
  {
    pattern:
      /\\(le|ge|ne|approx|equiv|pm|to|Rightarrow|Leftrightarrow|in|notin|subset|subseteq|cup|cap|emptyset|forall|exists|infty)/,
    text: '符号：直接写在 $...$ 之间即可',
  },
  { pattern: /\\(cdot|times)/, text: '运算符号：直接写在 $...$ 之间即可' },
]

const props = withDefaults(
  defineProps<{
    modelValue: string
    placeholder?: string
    maxlength?: number
  }>(),
  { placeholder: '在这里写题干，公式用 $...$ 包住' },
)

const counterMax = computed(() => props.maxlength ?? 0)

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const surfaceRef = ref<HTMLDivElement | null>(null)
const empty = ref(!props.modelValue.trim())
const hint = ref<MathSeg | null>(null)
const hintPreview = ref('')
const guidance = ref('')
const hintPoint = ref<{ x: number; y: number } | null>(null)
const HINT_WIDTH = 328
const HINT_GAP = 18
const HINT_MARGIN = 12

const hintRef = ref<HTMLElement | null>(null)
const hintBox = ref({ width: HINT_WIDTH, height: 136 })

const hintSource = computed(() => {
  const segment = hint.value
  if (!segment) return ''
  return segment.display ? `$$\n${segment.source}\n$$` : `$${segment.source}$`
})

const hintStyle = computed(() => {
  const point = hintPoint.value
  if (!point) return {}
  const { width, height } = hintBox.value
  const maxLeft = window.innerWidth - width - HINT_MARGIN
  const fitsRight = point.x + 16 + width <= window.innerWidth - HINT_MARGIN
  const left = fitsRight
    ? point.x + 16
    : Math.max(HINT_MARGIN, Math.min(point.x - width - 16, maxLeft))
  const maxTop = window.innerHeight - height - HINT_MARGIN
  const fitsBelow = point.y + HINT_GAP + height <= window.innerHeight - HINT_MARGIN
  const top = fitsBelow
    ? point.y + HINT_GAP
    : Math.max(HINT_MARGIN, Math.min(point.y - height - HINT_GAP, maxTop))
  return { left: `${left}px`, top: `${top}px` }
})

function measureHint(): void {
  const el = hintRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  if (rect.width > 0 && rect.height > 0) {
    hintBox.value = { width: rect.width, height: rect.height }
  }
}

function onPointerMove(event: PointerEvent): void {
  hintPoint.value = { x: event.clientX, y: event.clientY }
}

function trackPointer(): void {
  window.addEventListener('pointermove', onPointerMove, { passive: true })
}

function untrackPointer(): void {
  window.removeEventListener('pointermove', onPointerMove)
}

let composing = false

function scanMath(source: string): MathSeg[] {
  const nodes: MathSeg[] = []
  let index = 0
  while (index < source.length) {
    if (source[index] !== '$') {
      index += 1
      continue
    }
    const display = source[index + 1] === '$'
    const delimiter = display ? '$$' : '$'
    let cursor = index + delimiter.length
    let closed = -1
    while (cursor < source.length) {
      if (source[cursor] === '\\') {
        cursor += 2
        continue
      }
      if (source.startsWith(delimiter, cursor)) {
        closed = cursor
        break
      }
      cursor += 1
    }
    if (closed < 0) {
      index += 1
      continue
    }
    nodes.push({
      start: index,
      end: closed + delimiter.length,
      source: source.slice(index + delimiter.length, closed),
      display,
    })
    index = closed + delimiter.length
  }
  return nodes
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function mathHtml(seg: { source: string; display: boolean }): string {
  let rendered: string
  try {
    rendered = katex.renderToString(seg.source, { throwOnError: false, displayMode: seg.display })
  } catch {
    rendered = escapeHtml(seg.source)
  }
  return `<span class="math-node" contenteditable="false" data-src="${escapeHtml(seg.source).replace(/"/g, '&quot;')}" data-display="${seg.display ? '1' : '0'}">${rendered}</span>`
}

function renderHtml(source: string): string {
  const segments = scanMath(source)
  let html = ''
  let cursor = 0
  for (const seg of segments) {
    html += escapeHtml(source.slice(cursor, seg.start)).replace(/\n/g, '<br>')
    html += mathHtml(seg)
    cursor = seg.end
  }
  html += escapeHtml(source.slice(cursor)).replace(/\n/g, '<br>')
  return html
}

function serializeNode(node: Node, out: string[]): void {
  if (node.nodeType === Node.TEXT_NODE) {
    out.push((node.textContent ?? '').replace(/\u00a0/g, ' '))
    return
  }
  if (!(node instanceof HTMLElement)) return
  if (node.classList.contains('math-node')) {
    const src = node.dataset.src ?? ''
    out.push(node.dataset.display === '1' ? `$$${src}$$` : `$${src}$`)
    return
  }
  if (node.tagName === 'BR') {
    out.push('\n')
    return
  }
  if (node instanceof HTMLTextAreaElement) {
    out.push(node.value)
    return
  }
  const block = node.tagName === 'DIV' || node.tagName === 'P'
  if (block && out.length) out.push('\n')
  node.childNodes.forEach((child) => serializeNode(child, out))
}

function serialize(): string {
  const surface = surfaceRef.value
  if (!surface) return props.modelValue
  const out: string[] = []
  surface.childNodes.forEach((node) => serializeNode(node, out))
  return out.join('')
}

function renderSurface(source: string): void {
  const surface = surfaceRef.value
  if (!surface) return
  surface.innerHTML = renderHtml(source)
  empty.value = !source.trim()
}

function commit(): void {
  const value = serialize()
  empty.value = !value.trim()
  emit('update:modelValue', value)
}

function onInput(): void {
  if (composing) {
    empty.value = false
    return
  }
  commit()
}

function onCompositionStart(): void {
  composing = true
  empty.value = false
}

function onCompositionEnd(): void {
  composing = false
  commit()
  empty.value = !serialize().trim()
}

function onKeydown(event: KeyboardEvent): void {
  // 229 是 Safari/部分中文输入法在 composition 期间上报的 keyCode；
  // 只看 isComposing 在这些浏览器里仍会把确认候选词的 Enter 当成换行。
  if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault()
    document.execCommand('insertText', false, '\n')
  }
}

function onBlur(event: FocusEvent): void {
  const next = event.relatedTarget
  if (next instanceof Node && surfaceRef.value?.contains(next)) return
  const active = document.activeElement
  if (active instanceof HTMLElement && active.classList.contains('formula-input')) return
  commit()
  renderSurface(serialize())
  hint.value = null
}

function caretOffset(): number {
  const surface = surfaceRef.value
  const selection = window.getSelection()
  if (!surface || !selection || !selection.rangeCount) return -1
  const range = selection.getRangeAt(0)
  if (!surface.contains(range.startContainer)) return -1
  const probe = range.cloneRange()
  probe.selectNodeContents(surface)
  probe.setEnd(range.startContainer, range.startOffset)
  const holder = document.createElement('div')
  holder.appendChild(probe.cloneContents())
  const out: string[] = []
  holder.childNodes.forEach((node) => serializeNode(node, out))
  return out.join('').length
}

function placeCaretAtEnd(): void {
  const surface = surfaceRef.value
  const selection = window.getSelection()
  if (!surface || !selection) return
  const range = document.createRange()
  range.selectNodeContents(surface)
  range.collapse(false)
  selection.removeAllRanges()
  selection.addRange(range)
}

function onBodyClick(): void {
  const surface = surfaceRef.value
  if (!surface) return
  if (document.activeElement !== surface) {
    surface.focus()
    placeCaretAtEnd()
  }
}

function measureFormula(value: string): number {
  const mirror = document.createElement('span')
  mirror.style.position = 'fixed'
  mirror.style.visibility = 'hidden'
  mirror.style.whiteSpace = 'pre'
  mirror.style.fontFamily = 'var(--font-mono)'
  mirror.style.fontSize = '13px'
  document.body.appendChild(mirror)
  let widest = 0
  for (const line of value.split('\n')) {
    mirror.textContent = line || ' '
    widest = Math.max(widest, mirror.getBoundingClientRect().width)
  }
  mirror.remove()
  return widest
}

function sizeFormula(ta: HTMLTextAreaElement): void {
  ta.style.width = `${Math.min(560, Math.max(56, measureFormula(ta.value) + 22))}px`
  ta.style.height = '26px'
  if (ta.scrollHeight > 26) ta.style.height = `${ta.scrollHeight}px`
}

let pendingFormulaIndex = -1
let suppressNextSurfaceClick = false

function onSurfaceMousedown(event: MouseEvent): void {
  const surface = surfaceRef.value
  if (!surface || !surface.querySelector('.formula-input')) return
  const target = event.target instanceof Element ? event.target.closest('.math-node') : null
  if (!(target instanceof HTMLElement)) return
  // 当前打开的那个公式已经被替换成 textarea，计算序号时必须把它算进去，
  // 否则点在它后面的公式会少算一位，blur 后重新打开的是前一个。
  const nodes = [...surface.querySelectorAll('.math-node, .formula-input')]
  const index = nodes.indexOf(target)
  if (index >= 0) pendingFormulaIndex = index
}

function openFormula(block: HTMLElement, caretInside?: number, fresh = false): void {
  const surface = surfaceRef.value
  if (!surface) return
  pendingFormulaIndex = -1
  const source = serialize()
  const island = block.closest('.math-node') ?? block
  const islands = [...surface.querySelectorAll('.math-node')]
  const segment = scanMath(source)[islands.indexOf(island as HTMLElement)]
  if (!segment) return
  const originalText = source.slice(segment.start, segment.end)
  const input = document.createElement('textarea')
  input.className = 'formula-input'
  input.value = originalText
  input.spellcheck = false
  block.replaceWith(input)
  sizeFormula(input)
  input.focus()
  const rect = input.getBoundingClientRect()
  hintPoint.value = { x: rect.right, y: rect.bottom }
  const pad = originalText.startsWith('$$') ? 2 : 1
  if (typeof caretInside === 'number') {
    const pos = pad + Math.max(0, Math.min(caretInside, originalText.length - pad * 2))
    input.setSelectionRange(pos, pos)
  } else {
    input.setSelectionRange(pad, pad)
  }
  hint.value = { ...segment }

  input.addEventListener('input', () => {
    sizeFormula(input)
    const value = input.value
    if (value.length < 3) {
      hint.value = null
      return
    }
    const display = value.startsWith('$$')
    const inner = display ? value.slice(2, -2) : value.slice(1, -1)
    hint.value = { start: 0, end: 0, source: inner, display }
  })

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      input.blur()
    }
  })

  input.addEventListener('blur', () => {
    hint.value = null
    const reopenIndex = pendingFormulaIndex
    pendingFormulaIndex = -1
    const rest = source.slice(segment.end)
    // 新插入的公式首次渲染时补一个空格，光标才能停在公式外继续插入下一个符号。
    const value = fresh && !/^\s/.test(rest) ? `${input.value} ` : input.value
    const next = source.slice(0, segment.start) + value + rest
    emit('update:modelValue', next)
    renderSurface(next)
    const islands = [...surface.querySelectorAll('.math-node')]
    const nextIsland = reopenIndex >= 0 ? islands[reopenIndex] : null
    if (nextIsland instanceof HTMLElement) {
      suppressNextSurfaceClick = true
      openFormula(nextIsland)
      window.setTimeout(() => {
        suppressNextSurfaceClick = false
      }, 0)
    }
  })
}

function onSurfaceClick(event: MouseEvent): void {
  if (suppressNextSurfaceClick) {
    suppressNextSurfaceClick = false
    return
  }
  const target = event.target instanceof Element ? event.target.closest('.katex') : null
  if (target instanceof HTMLElement) {
    event.preventDefault()
    openFormula(target)
  }
}

function insertIntoFormula(
  box: HTMLTextAreaElement,
  payload: { text: string; caret: number; command: boolean; block?: boolean },
): void {
  if (/^\$\$?$/.test(payload.text.trim())) return
  const start = box.selectionStart ?? box.value.length
  const end = box.selectionEnd ?? start
  box.value = box.value.slice(0, start) + payload.text + box.value.slice(end)
  const pos = start + payload.caret
  box.setSelectionRange(pos, pos)
  box.dispatchEvent(new Event('input', { bubbles: true }))
  box.focus()
}

function insertSnippet(payload: {
  text: string
  caret: number
  command: boolean
  block?: boolean
}): void {
  const surface = surfaceRef.value
  if (!surface) return
  if (
    document.activeElement instanceof HTMLTextAreaElement &&
    document.activeElement.classList.contains('formula-input')
  ) {
    insertIntoFormula(document.activeElement, payload)
    return
  }
  surface.focus()
  const selection = window.getSelection()
  if (!selection) return
  if (!selection.rangeCount || !surface.contains(selection.getRangeAt(0).startContainer)) {
    placeCaretAtEnd()
  }
  const before = serialize()
  const offset = caretOffset()
  const at = offset < 0 ? before.length : offset
  if (offset >= 0 && scanMath(before).some((seg) => offset > seg.start && offset < seg.end)) return

  let text = payload.text
  let pad = 0
  let caretInInner = payload.caret
  if (payload.block) {
    const marked = `${text.slice(0, payload.caret)}|${text.slice(payload.caret)}`
    const markedInner = marked
      .replace(/^\n+/, '')
      .replace(/^\$\$\n?/, '')
      .replace(/\n?\$\$$/, '')
      .trim()
    const marker = markedInner.indexOf('|')
    caretInInner = marker >= 0 ? marker : 0
    const inner = text
      .replace(/^\n+/, '')
      .replace(/\n+$/, '')
      .replace(/^\$\$\n?/, '')
      .replace(/\n?\$\$$/, '')
      .trim()
    const lead = at > 0 && !before.slice(0, at).endsWith('\n') ? '\n' : ''
    text = `${lead}$$\n${inner}\n$$`
    pad = lead.length + 3
  } else if (!text.includes('$')) {
    text = `$${text}$`
    pad = 1
  }

  const next = before.slice(0, at) + text + before.slice(at)
  emit('update:modelValue', next)
  renderSurface(next)
  const slot = at + pad + (payload.block ? caretInInner : payload.caret)
  const islands = [...surface.querySelectorAll('.math-node')]
  const segments = scanMath(next)
  const index = segments.findIndex((seg) => slot > seg.start && slot <= seg.end)
  const island = islands[index]
  if (island instanceof HTMLElement) {
    const seg = segments[index]
    const pad = seg?.display ? 2 : 1
    const inside = seg ? slot - seg.start - pad : undefined
    openFormula(island, inside, true)
  }
}

watch(hint, async (seg) => {
  if (!seg) {
    untrackPointer()
    hintPreview.value = ''
    guidance.value = ''
    return
  }
  trackPointer()
  try {
    // 空花括号在预览里换成方框，模板结构才看得出。
    const previewSource = seg.source.replace(/\{\s*\}/g, '{\\boxed{\\phantom{0}}}')
    hintPreview.value = katex.renderToString(previewSource, {
      throwOnError: false,
      displayMode: seg.display,
    })
  } catch {
    hintPreview.value = ''
  }
  const matched = HINT_RULES.find((rule) => rule.pattern.test(seg.source))
  if (matched) guidance.value = matched.text
  else if (seg.display) guidance.value = '块级公式：内容写在两个 $$ 之间，独占一行'
  else guidance.value = '在 $...$ 之间直接写 LaTeX'
  await nextTick()
  measureHint()
})

watch(
  () => props.modelValue,
  (value) => {
    if (surfaceRef.value && document.activeElement === surfaceRef.value) return
    if (serialize() === value) return
    renderSurface(value)
  },
)

onMounted(() => {
  renderSurface(props.modelValue)
})

onBeforeUnmount(() => {
  untrackPointer()
})
</script>

<template>
  <div class="math-editor">
    <section class="math-editor__card" aria-label="题干编辑">
      <div class="math-editor__toolbar">
        <MathInserter @insert="insertSnippet" />
      </div>

      <div class="math-editor__body" @click.self="onBodyClick">
        <div
          ref="surfaceRef"
          class="math-editor__surface"
          contenteditable="true"
          role="textbox"
          :aria-label="placeholder"
          aria-multiline="true"
          spellcheck="false"
          @input="onInput"
          @compositionstart="onCompositionStart"
          @compositionend="onCompositionEnd"
          @click="onSurfaceClick"
          @mousedown="onSurfaceMousedown"
          @keydown="onKeydown"
          @blur="onBlur"
        ></div>
        <p v-if="empty" class="math-editor__placeholder">{{ placeholder }}</p>
      </div>

      <footer v-if="counterMax > 0" class="math-editor__footer">
        <span class="math-editor__count" :class="{ 'is-over': modelValue.length > counterMax }">
          {{ modelValue.length }} / {{ counterMax }}
        </span>
      </footer>
    </section>

    <Teleport v-if="hint && hintPoint" to="body">
      <aside ref="hintRef" class="math-hint" :style="hintStyle" role="status" aria-live="polite">
        <span class="math-hint__preview">
          <span class="math-hint__render">
            <!-- eslint-disable-next-line vue/no-v-html -- KaTeX 渲染结果 -->
            <span v-html="hintPreview"></span>
          </span>
          <code class="math-hint__source">{{ hintSource }}</code>
        </span>
        <span class="math-hint__body">
          <span class="math-hint__kicker">填写提示</span>
          <span class="math-hint__text">{{ guidance }}</span>
        </span>
      </aside>
    </Teleport>
  </div>
</template>

<style scoped>
.math-editor {
  width: 100%;
  max-width: none;
  margin: 0;
}

.math-editor__card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  transition:
    border-color 0.15s ease,
    box-shadow 0.15s ease;
}

.math-editor__card:focus-within {
  border-color: var(--color-primary-border);
  box-shadow: 0 0 0 3px var(--color-primary-softer);
}

.math-editor__toolbar {
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
}

.math-editor__body {
  position: relative;
  min-height: 260px;
}

.math-editor__surface {
  min-height: 260px;
  padding: 20px 22px;
  color: var(--color-text-1);
  font-size: 15px;
  line-height: 28px;
  white-space: pre-wrap;
  overflow-wrap: break-word;
  outline: none;
}

.math-editor__surface :deep(.math-node) {
  display: inline-block;
  margin: 0 1px;
  padding: 0 2px;
  border-radius: 4px;
  cursor: pointer;
  transition: background-color 0.12s ease;
}

.math-editor__surface :deep(.math-node:hover) {
  background: var(--color-primary-softer);
}

:deep(.formula-input) {
  display: inline-block;
  min-width: 56px;
  margin: 0 2px;
  padding: 2px 6px;
  border: 1px solid var(--color-primary);
  border-radius: 4px;
  background: var(--color-primary-soft);
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: 13px;
  line-height: 20px;
  outline: none;
  resize: none;
  vertical-align: middle;
  white-space: pre;
  overflow: hidden;
}

.math-editor__placeholder {
  position: absolute;
  top: 20px;
  left: 22px;
  margin: 0;
  color: var(--color-text-3);
  font-size: 14px;
  pointer-events: none;
}

.math-editor__footer {
  display: flex;
  justify-content: flex-end;
  padding: 7px 16px 8px;
  border-top: 1px solid var(--color-border);
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 18px;
  font-variant-numeric: tabular-nums;
}

.math-editor__count.is-over {
  color: var(--color-danger-text);
}

.math-hint {
  position: fixed;
  z-index: 50;
  display: flex;
  flex-direction: column;
  width: 328px;
  border: 1px solid var(--color-border);
  border-left: 3px solid var(--color-primary);
  border-radius: 0;
  background: var(--color-surface);
  box-shadow: var(--shadow-pop);
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 18px;
  pointer-events: none;
  animation: math-hint-in 120ms ease-out;
}

.math-hint__preview {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 76px;
  padding: 12px 16px 20px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-1);
  overflow: hidden;
}

.math-hint__render {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 44px;
}

.math-hint__preview :deep(.katex) {
  font-size: 2.6em;
}

.math-hint__source {
  position: absolute;
  right: 16px;
  bottom: 6px;
  max-width: 62%;
  overflow: hidden;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.math-hint__body {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 16px 12px;
}

.math-hint__kicker {
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  line-height: 16px;
  letter-spacing: 0.1em;
}

.math-hint__text {
  min-width: 0;
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 19px;
}

@keyframes math-hint-in {
  from {
    opacity: 0;
    transform: translateY(-3px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (max-width: 767px) {
  .math-editor__surface {
    padding: 16px;
  }
}
</style>
