<script setup lang="ts">
import { computed } from 'vue'
import type { GeneratedQuestion } from '../../api/types'
import MarkdownRenderer from '../common/MarkdownRenderer.vue'
import {
  difficultyLabel,
  formatDate,
  questionTypeLabel,
  validationStatusLabel,
} from '../../utils/question'

const props = defineProps<{
  question: GeneratedQuestion
  index: number
}>()

const emit = defineEmits<{ open: [] }>()

const number = computed(() => String(props.index).padStart(2, '0'))
const typeText = computed(() => questionTypeLabel(props.question.question_type))
const difficultyText = computed(() => difficultyLabel(props.question.difficulty))
const validationText = computed(() => validationStatusLabel(props.question.validation_status))
const validationClass = computed(() => {
  if (props.question.validation_status === 'valid') return 'tag--ok'
  if (props.question.validation_status === 'invalid') return 'tag--fail'
  return 'tag--draft'
})
const hasOptions = computed(() => Boolean(props.question.options?.length))
const practiceText = computed(() => {
  if (props.question.practice_count === undefined) return ''
  const total = props.question.practice_count
  const correct = props.question.correct_count ?? 0
  const last = props.question.last_practiced_at
    ? ` · 最近 ${formatDate(props.question.last_practiced_at)}`
    : ''
  return `练习 ${total} 次 · 答对 ${correct} 次${last}`
})
</script>

<template>
  <article class="gen-card">
    <div class="gen-card__head">
      <span class="gen-card__no" aria-hidden="true">{{ number }}</span>
      <div class="gen-card__tags">
        <span class="tag">{{ typeText }}</span>
        <span class="tag tag--point">{{ difficultyText }}</span>
        <span class="tag" :class="validationClass">{{ validationText }}</span>
      </div>
    </div>

    <div class="gen-card__body">
      <div class="gen-card__stem">
        <MarkdownRenderer :content="question.content_md" />
      </div>

      <ol v-if="hasOptions" class="gen-card__options">
        <li v-for="option in question.options" :key="option.label" class="gen-card__option">
          <span class="gen-card__option-label">{{ option.label }}</span>
          <MarkdownRenderer :content="option.content_md" compact />
        </li>
      </ol>

      <p v-if="practiceText" class="gen-card__practice">{{ practiceText }}</p>
    </div>

    <footer class="gen-card__foot">
      <button class="gen-card__open" type="button" aria-haspopup="dialog" @click="emit('open')">
        查看详情
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </button>
    </footer>
  </article>
</template>

<style scoped>
.gen-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  transition:
    border-color 0.15s ease,
    transform 0.16s ease;
  animation: calm-rise-in 0.3s cubic-bezier(0.22, 1, 0.36, 1) backwards;
  animation-delay: calc(var(--gen-index, 0) * 50ms);
}

.gen-card:hover {
  border-color: var(--color-border-strong);
  transform: translateY(-2px);
}

.gen-card__head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 9px 14px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
}

.gen-card__no {
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  line-height: 22px;
  letter-spacing: 0.08em;
}

.gen-card__body {
  flex: 1;
  padding: 12px 14px 10px;
}

.gen-card__tags {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  margin-left: auto;
}

.gen-card__tags .tag {
  height: 22px;
  padding: 0 7px;
  font-size: 11px;
}

.gen-card__stem {
  max-width: 50em;
  padding: 2px 0 2px 11px;
  border-left: 2px solid var(--color-border-strong);
  font-size: 14px;
  line-height: 23px;
  font-weight: 500;
  text-wrap: pretty;
}

.gen-card__stem :deep(.markdown-renderer) {
  font-weight: 500;
}

.gen-card__stem :deep(.markdown-renderer p) {
  margin-bottom: var(--space-2);
}

.gen-card__stem :deep(.markdown-renderer > :last-child) {
  margin-bottom: 0;
}

.gen-card__options {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 12px 0 0;
  padding: 10px 0 0;
  border-top: 1px dashed var(--color-border);
  list-style: none;
}

.gen-card__practice {
  margin-top: var(--space-2);
  color: var(--color-text-3);
  font-size: var(--text-sm);
  line-height: var(--text-sm-leading);
  font-variant-numeric: tabular-nums;
}

.gen-card__option {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
}

.gen-card__option-label {
  flex: none;
  min-width: 1.5em;
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  line-height: 24px;
}

.gen-card__foot {
  margin-top: auto;
  padding: 0 14px;
  border-top: 1px solid var(--color-border);
}

.gen-card__open {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  min-height: 42px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-text-3);
  font-size: 12px;
  line-height: 18px;
  text-align: left;
}

.gen-card__open svg {
  width: 14px;
  height: 14px;
  transition:
    transform 0.15s ease,
    color 0.15s ease;
}

.gen-card__open:hover {
  color: var(--color-primary-active);
}

.gen-card__open:hover svg {
  color: var(--color-primary);
  transform: translateX(2px);
}
</style>
