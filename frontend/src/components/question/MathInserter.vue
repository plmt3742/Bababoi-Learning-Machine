<script setup lang="ts">
import { computed, ref } from 'vue'
import katex from 'katex'

interface Snippet {
  icon: string
  title: string
  text: string
  group: string
  block?: boolean
}

const GROUPS = [
  { id: 'struct', name: '结构' },
  { id: 'calculus', name: '微积分' },
  { id: 'linear', name: '线代' },
  { id: 'prob', name: '概率' },
  { id: 'relation', name: '关系' },
  { id: 'greek', name: '希腊' },
  { id: 'physics', name: '物理' },
] as const

const SNIPPETS: Snippet[] = [
  { group: 'struct', icon: '\\sum', title: '块级公式', text: '\n$$\n|\n$$\n' },
  { group: 'struct', icon: '\\frac{a}{b}', title: '分式', text: '\\frac{|}{}' },
  { group: 'struct', icon: '\\sqrt{x}', title: '根号', text: '\\sqrt{|}' },
  { group: 'struct', icon: '\\sqrt[n]{x}', title: 'n 次根', text: '\\sqrt[|]{}' },
  { group: 'struct', icon: 'x_{n}', title: '下标', text: 'x_{|}' },
  { group: 'struct', icon: 'x^{n}', title: '上标', text: 'x^{|}' },
  { group: 'struct', icon: '\\left(x\\right)', title: '自适应括号', text: '\\left( | \\right)' },
  { group: 'struct', icon: '\\left|x\\right|', title: '绝对值', text: '\\left|‸\\right|' },
  {
    group: 'struct',
    icon: '\\begin{cases}a & x>0\\ 0 & x\\le 0\\end{cases}',
    title: '分段函数',
    text: '\\begin{cases}\n|, & x > 0 \\\\\n0, & x \\le 0\n\\end{cases}',
    block: true,
  },
  {
    group: 'struct',
    icon: '\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}',
    title: '矩阵',
    text: '\\begin{pmatrix} | & b \\\\ c & d \\end{pmatrix}',
  },
  {
    group: 'struct',
    icon: '\\begin{vmatrix}a&b\\\\c&d\\end{vmatrix}',
    title: '行列式',
    text: '\\begin{vmatrix} | & b \\\\ c & d \\end{vmatrix}',
  },
  { group: 'struct', icon: '\\vec{a}', title: '向量', text: '\\vec{|}' },

  { group: 'calculus', icon: '\\int_{a}^{b}', title: '积分', text: '\\int_{|}^{} ' },
  { group: 'calculus', icon: '\\iint', title: '二重积分', text: '\\iint_{|}^{} ' },
  { group: 'calculus', icon: '\\iiint', title: '三重积分', text: '\\iiint_{|}^{} ' },
  { group: 'calculus', icon: '\\oint', title: '环路积分', text: '\\oint_{|}^{} ' },
  { group: 'calculus', icon: '\\mathrm{d}x', title: '微分', text: '\\,\\mathrm{d}|' },
  { group: 'calculus', icon: '\\lim_{x\\to}', title: '极限', text: '\\lim_{x \\to |}' },
  {
    group: 'calculus',
    icon: '\\frac{\\mathrm{d}}{\\mathrm{d}x}',
    title: '导数',
    text: '\\frac{\\mathrm{d}|}{\\mathrm{d}x}',
  },
  {
    group: 'calculus',
    icon: '\\frac{\\partial}{\\partial x}',
    title: '偏导',
    text: '\\frac{\\partial |}{\\partial x}',
  },
  {
    group: 'calculus',
    icon: '\\frac{\\partial^2}{\\partial x^2}',
    title: '二阶偏导',
    text: '\\frac{\\partial^2 |}{\\partial x^2}',
  },
  { group: 'calculus', icon: '\\sum_{i=1}^{n}', title: '求和', text: '\\sum_{i=1}^{n} |' },
  { group: 'calculus', icon: '\\prod_{i=1}^{n}', title: '连乘', text: '\\prod_{i=1}^{n} |' },
  { group: 'calculus', icon: '\\infty', title: '无穷', text: '\\infty' },
  { group: 'calculus', icon: '\\Delta x', title: '增量', text: '\\Delta |' },
  { group: 'calculus', icon: '\\nabla', title: '梯度', text: '\\nabla |' },

  { group: 'linear', icon: 'A^{T}', title: '转置', text: '|^{T}' },
  { group: 'linear', icon: 'A^{-1}', title: '逆矩阵', text: '|^{-1}' },
  { group: 'linear', icon: '\\operatorname{rank}', title: '秩', text: '\\operatorname{rank}|' },
  { group: 'linear', icon: '\\lambda', title: '特征值', text: '\\lambda' },
  { group: 'linear', icon: '\\cdot', title: '点乘', text: '\\cdot ' },
  { group: 'linear', icon: '\\times', title: '叉乘', text: '\\times ' },
  { group: 'linear', icon: '\\lVert x\\rVert', title: '范数', text: '\\lVert | \\rVert' },
  { group: 'linear', icon: 'E', title: '单位矩阵', text: 'E' },
  { group: 'linear', icon: '\\overline{A}', title: '上划线', text: '\\overline{|}' },

  { group: 'prob', icon: 'E(X)', title: '期望', text: 'E(|)' },
  { group: 'prob', icon: 'D(X)', title: '方差', text: 'D(|)' },
  { group: 'prob', icon: 'P(A\\mid B)', title: '条件概率', text: 'P(A \\mid |)' },
  { group: 'prob', icon: '\\sim', title: '服从分布', text: '\\sim ' },
  { group: 'prob', icon: 'N(\\mu,\\sigma^2)', title: '正态分布', text: 'N(\\mu, \\sigma^2)' },
  { group: 'prob', icon: '\\binom{n}{k}', title: '组合', text: '\\binom{n}{|}' },
  { group: 'prob', icon: 'A_{n}^{k}', title: '排列', text: 'A_{n}^{|}' },
  { group: 'prob', icon: '\\bar{x}', title: '样本均值', text: '\\bar{|}' },
  { group: 'prob', icon: '\\lambda', title: 'lambda', text: '\\lambda' },
  { group: 'prob', icon: '\\mu', title: 'mu', text: '\\mu' },
  { group: 'prob', icon: '\\sigma', title: 'sigma', text: '\\sigma' },
  { group: 'prob', icon: '\\rho', title: '相关系数', text: '\\rho' },
  { group: 'prob', icon: '\\Phi', title: '分布函数', text: '\\Phi' },
  { group: 'prob', icon: '\\varphi', title: '密度函数', text: '\\varphi' },

  { group: 'relation', icon: '\\le', title: '≤', text: '\\le ' },
  { group: 'relation', icon: '\\ge', title: '≥', text: '\\ge ' },
  { group: 'relation', icon: '\\ne', title: '≠', text: '\\ne ' },
  { group: 'relation', icon: '\\approx', title: '≈', text: '\\approx ' },
  { group: 'relation', icon: '\\equiv', title: '≡', text: '\\equiv ' },
  { group: 'relation', icon: '\\pm', title: '±', text: '\\pm ' },
  { group: 'relation', icon: '\\to', title: '→', text: '\\to ' },
  { group: 'relation', icon: '\\Rightarrow', title: '⇒', text: '\\Rightarrow ' },
  { group: 'relation', icon: '\\Leftrightarrow', title: '⇔', text: '\\Leftrightarrow ' },
  { group: 'relation', icon: '\\in', title: '∈', text: '\\in ' },
  { group: 'relation', icon: '\\notin', title: '∉', text: '\\notin ' },
  { group: 'relation', icon: '\\subset', title: '⊂', text: '\\subset ' },
  { group: 'relation', icon: '\\subseteq', title: '⊆', text: '\\subseteq ' },
  { group: 'relation', icon: '\\cup', title: '∪', text: '\\cup ' },
  { group: 'relation', icon: '\\cap', title: '∩', text: '\\cap ' },
  { group: 'relation', icon: '\\emptyset', title: '∅', text: '\\emptyset' },
  { group: 'relation', icon: '\\forall', title: '∀', text: '\\forall ' },
  { group: 'relation', icon: '\\exists', title: '∃', text: '\\exists ' },
  { group: 'relation', icon: '\\infty', title: '∞', text: '\\infty' },
  { group: 'relation', icon: '^{\\circ}', title: '度', text: '^{\\circ}' },

  { group: 'greek', icon: '\\alpha', title: 'alpha', text: '\\alpha' },
  { group: 'greek', icon: '\\beta', title: 'beta', text: '\\beta' },
  { group: 'greek', icon: '\\gamma', title: 'gamma', text: '\\gamma' },
  { group: 'greek', icon: '\\delta', title: 'delta', text: '\\delta' },
  { group: 'greek', icon: '\\varepsilon', title: 'epsilon', text: '\\varepsilon' },
  { group: 'greek', icon: '\\theta', title: 'theta', text: '\\theta' },
  { group: 'greek', icon: '\\lambda', title: 'lambda', text: '\\lambda' },
  { group: 'greek', icon: '\\mu', title: 'mu', text: '\\mu' },
  { group: 'greek', icon: '\\pi', title: 'pi', text: '\\pi' },
  { group: 'greek', icon: '\\rho', title: 'rho', text: '\\rho' },
  { group: 'greek', icon: '\\sigma', title: 'sigma', text: '\\sigma' },
  { group: 'greek', icon: '\\phi', title: 'phi', text: '\\phi' },
  { group: 'greek', icon: '\\omega', title: 'omega', text: '\\omega' },
  { group: 'greek', icon: '\\Gamma', title: 'Gamma', text: '\\Gamma' },
  { group: 'greek', icon: '\\Delta', title: 'Delta', text: '\\Delta' },
  { group: 'greek', icon: '\\Theta', title: 'Theta', text: '\\Theta' },
  { group: 'greek', icon: '\\Lambda', title: 'Lambda', text: '\\Lambda' },
  { group: 'greek', icon: '\\Sigma', title: 'Sigma', text: '\\Sigma' },
  { group: 'greek', icon: '\\Phi', title: 'Phi', text: '\\Phi' },
  { group: 'greek', icon: '\\Omega', title: 'Omega', text: '\\Omega' },

  { group: 'physics', icon: '\\vec{F}', title: '矢量', text: '\\vec{|}' },
  { group: 'physics', icon: '\\hat{e}', title: '单位矢量', text: '\\hat{|}' },
  { group: 'physics', icon: '\\bar{v}', title: '平均值', text: '\\bar{|}' },
  { group: 'physics', icon: '\\omega', title: '角速度', text: '\\omega' },
  { group: 'physics', icon: '\\theta', title: '角度', text: '\\theta' },
  { group: 'physics', icon: '\\mu', title: '摩擦系数', text: '\\mu' },
  { group: 'physics', icon: '\\Omega', title: '欧姆', text: '\\Omega' },
  { group: 'physics', icon: '\\Delta', title: '变化量', text: '\\Delta |' },
]

const activeGroup = ref<string>('struct')
const visible = computed(() => SNIPPETS.filter((item) => item.group === activeGroup.value))

function iconHtml(source: string): string {
  try {
    return katex.renderToString(source, { throwOnError: false, output: 'html' })
  } catch {
    return source
  }
}

const emit = defineEmits<{
  insert: [payload: { text: string; caret: number; command: boolean; block?: boolean }]
}>()

function pick(item: Snippet): void {
  const slot = item.text.indexOf('‸')
  const marker = slot >= 0 ? slot : item.text.indexOf('|')
  emit('insert', {
    text: slot >= 0 ? item.text.replace('‸', '') : item.text.replace('|', ''),
    caret: marker < 0 ? item.text.length : marker,
    command: !item.text.includes('{') && !item.text.includes('$'),
    block: item.block === true,
  })
}
</script>

<template>
  <div class="inserter">
    <div class="inserter__groups" role="tablist" aria-label="符号分组">
      <button
        v-for="group in GROUPS"
        :key="group.id"
        class="inserter__group"
        :class="{ 'is-active': activeGroup === group.id }"
        type="button"
        role="tab"
        :aria-selected="activeGroup === group.id"
        @mousedown.prevent
        @click="activeGroup = group.id"
      >
        {{ group.name }}
      </button>
    </div>

    <div
      class="inserter__row"
      role="group"
      :aria-label="`${GROUPS.find((g) => g.id === activeGroup)?.name}符号`"
    >
      <button
        v-for="item in visible"
        :key="item.title + item.text"
        class="inserter__key"
        type="button"
        :title="item.title"
        :aria-label="item.title"
        @mousedown.prevent
        @click="pick(item)"
      >
        <!-- eslint-disable-next-line vue/no-v-html -- KaTeX 自己生成的标记 -->
        <span class="inserter__icon" aria-hidden="true" v-html="iconHtml(item.icon)"></span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.inserter {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 12px 10px;
}

.inserter__groups {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
}

.inserter__group {
  padding: 3px 10px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 20px;
  cursor: pointer;
}

.inserter__group:hover {
  background: var(--color-surface-hover);
  color: var(--color-text-1);
}

.inserter__group.is-active {
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
  font-weight: 600;
}

.inserter__row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  min-height: 38px;
}

.inserter__key {
  display: grid;
  place-items: center;
  min-width: 38px;
  height: 34px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: var(--color-surface-subtle);
  color: var(--color-text-2);
  cursor: pointer;
  transition:
    background-color 0.12s ease,
    border-color 0.12s ease;
}

.inserter__key:hover {
  border-color: var(--color-primary-border);
  background: var(--color-primary-softer);
}

.inserter__key:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 1px;
}

.inserter__icon {
  display: inline-flex;
  align-items: center;
  font-size: 13px;
  line-height: 1;
}

.inserter__icon :deep(.katex) {
  font-size: 1.05em;
}
</style>
