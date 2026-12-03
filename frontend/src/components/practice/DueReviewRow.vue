<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import type { PracticeDueItem } from '../../api/types'
import {
  dueReasonLabel,
  resolvePracticeQuestionType,
} from '../../utils/practice'
import {
  masteryStatusLabel,
  questionTextPreview,
  questionTypeLabel,
} from '../../utils/question'
import QuestionStemPreview from '../question/QuestionStemPreview.vue'

const props = defineProps<{
  item: PracticeDueItem
  index: number
}>()

const typeLabel = computed(() =>
  questionTypeLabel(resolvePracticeQuestionType(props.item.generated_question)),
)
const number = computed(() => String(props.index + 1).padStart(2, '0'))
const to = computed(() => `/questions/${props.item.parent.id}`)
const ariaLabel = computed(
  () =>
    `查看错题：${questionTextPreview(props.item.generated_question.content_md, 40)}，掌握度${masteryStatusLabel(
      props.item.parent.mastery_status,
    )}，复习${dueReasonLabel(props.item.due_reason)}`,
)
</script>

<template>
  <RouterLink class="due-card" :to="to" :aria-label="ariaLabel">
    <span class="due-card__index">{{ number }}</span>

    <span class="due-card__main">
      <span class="due-card__eyebrow">
        <span class="due-card__subject">{{ item.parent.subject }}</span>
        <span class="due-card__type">{{ typeLabel }}</span>
      </span>
      <span class="due-card__stem">
        <QuestionStemPreview
          :content="item.generated_question.content_md"
          :lines="2"
          :limit="110"
        />
      </span>
    </span>

    <span class="due-card__meta">
      <span
        class="due-card__meta-item"
        :aria-label="`掌握度：${masteryStatusLabel(item.parent.mastery_status)}`"
      >
        <span
          class="due-card__icon"
          :class="`is-${item.parent.mastery_status}`"
          aria-hidden="true"
        >
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6">
            <circle cx="8" cy="8" r="6" />
            <template v-if="item.parent.mastery_status === 'mastered'">
              <path d="m5 8 2 2 4-4" stroke-linecap="round" stroke-linejoin="round" />
            </template>
            <template v-else-if="item.parent.mastery_status === 'reviewing'">
              <path d="M8 2a6 6 0 0 1 0 12" fill="currentColor" stroke="none" opacity="0.35" />
            </template>
            <template v-else>
              <circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none" />
            </template>
          </svg>
        </span>
        <b>{{ masteryStatusLabel(item.parent.mastery_status) }}</b>
      </span>
      <span
        class="due-card__meta-item"
        :aria-label="`复习：${dueReasonLabel(item.due_reason)}`"
      >
        <span class="due-card__icon" aria-hidden="true">
          <svg
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <circle cx="8" cy="8" r="6" />
            <path d="M8 4.5V8l2.4 1.4" />
          </svg>
        </span>
        <b>{{ dueReasonLabel(item.due_reason) }}</b>
      </span>
    </span>

    <span class="due-card__go" aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="m9 6 6 6-6 6" />
      </svg>
    </span>
  </RouterLink>
</template>

<style scoped>
.due-card {
  position: relative;
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) 132px 44px;
  align-items: center;
  gap: 18px;
  min-width: 0;
  padding: 14px 18px;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  color: inherit;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease,
    transform 0.15s ease;
}

.due-card::before {
  content: '';
  position: absolute;
  top: 12px;
  bottom: 12px;
  left: 0;
  width: 2px;
  border-radius: 2px;
  background: var(--color-primary);
  transform: scaleY(0);
  transform-origin: center;
  transition: transform 0.18s ease;
}

.due-card:hover::before,
.due-card:focus-visible::before {
  transform: scaleY(1);
}

.due-card:hover {
  border-color: var(--color-border-strong);
  background: var(--color-surface-hover);
  color: inherit;
}

.due-card:focus-visible {
  outline-offset: -3px;
}

.due-card__index {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 20px;
}

.due-card__main {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.due-card__eyebrow {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
}

.due-card__subject {
  color: var(--color-primary-active);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.due-card__type {
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 16px;
}

.due-card__stem {
  color: var(--color-text-1);
  font-size: 15px;
  line-height: 23px;
  font-weight: 500;
  overflow-wrap: anywhere;
}

.due-card__meta {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  padding-left: 16px;
  border-left: 1px solid var(--color-border);
}

.due-card__meta-item {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.due-card__icon {
  display: inline-grid;
  flex: none;
  width: 14px;
  height: 14px;
  place-items: center;
  color: var(--color-text-3);
}

.due-card__icon svg {
  width: 14px;
  height: 14px;
}

.due-card__icon.is-mastered {
  color: var(--color-success);
}

.due-card__icon.is-reviewing {
  color: var(--color-warning);
}

.due-card__icon.is-unmastered {
  color: var(--color-danger);
}

.due-card__meta-item b {
  overflow: hidden;
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 16px;
  font-weight: 500;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.due-card__go {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: var(--color-primary-soft);
  color: var(--color-primary-active);
  transition:
    background-color 0.16s ease,
    color 0.16s ease,
    transform 0.16s ease;
}

.due-card__go svg {
  width: 18px;
  height: 18px;
}

.due-card:hover .due-card__go,
.due-card:focus-visible .due-card__go {
  background: var(--color-primary);
  color: var(--color-on-primary);
  transform: translateX(1px);
}

@media (max-width: 900px) {
  .due-card {
    grid-template-columns: 24px minmax(0, 1fr) 40px;
    grid-template-areas:
      'index main go'
      '. meta meta';
    gap: 8px 12px;
    padding: 12px 16px;
  }

  .due-card__index {
    grid-area: index;
  }

  .due-card__main {
    grid-area: main;
  }

  .due-card__meta {
    grid-area: meta;
    flex-direction: row;
    flex-wrap: wrap;
    gap: 4px 20px;
    margin-top: 2px;
    padding: 8px 0 0;
    border-top: 1px solid var(--color-border);
    border-left: 0;
  }

  .due-card__go {
    grid-area: go;
    width: 40px;
    height: 40px;
  }
}

@media (max-width: 767px) {
  .due-card {
    grid-template-columns: 22px minmax(0, 1fr) 36px;
    padding: 12px 14px;
  }

  .due-card__stem {
    font-size: 14px;
    line-height: 22px;
  }

  .due-card__go {
    width: 36px;
    height: 36px;
  }

  .due-card__go svg {
    width: 16px;
    height: 16px;
  }
}
</style>
