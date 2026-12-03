<script setup lang="ts">
import { computed } from 'vue'
import MarkdownRenderer from '../common/MarkdownRenderer.vue'
import { questionTextPreview } from '../../utils/question'

const props = withDefaults(
  defineProps<{
    content: string
    lines?: 2 | 3
    limit?: number
    fallback?: string
  }>(),
  {
    lines: 2,
    limit: 120,
    fallback: '题干待补全，点开原题补全。',
  },
)

const readable = computed(() => questionTextPreview(props.content, props.limit) !== '题干待补全')
</script>

<template>
  <span class="stem-preview" :class="`stem-preview--${lines}`">
    <MarkdownRenderer
      v-if="readable"
      class="stem-preview__markdown"
      :content="content"
      compact
    />
    <span v-else class="stem-preview__fallback">{{ fallback }}</span>
  </span>
</template>

<style scoped>
.stem-preview {
  display: block;
  overflow: hidden;
  color: inherit;
  font-size: inherit;
  line-height: inherit;
}

.stem-preview--2 {
  max-height: 2.9em;
}

.stem-preview--3 {
  max-height: 4.35em;
}

.stem-preview__markdown {
  color: inherit;
  font-size: inherit;
  line-height: inherit;
}

.stem-preview__markdown :deep(p) {
  margin: 0;
  color: inherit;
  font-size: inherit;
  line-height: inherit;
}

.stem-preview__markdown :deep(ul),
.stem-preview__markdown :deep(ol) {
  margin: 0;
  padding-left: 1.2em;
}

.stem-preview__markdown :deep(li) {
  margin: 0;
  font-size: inherit;
  line-height: inherit;
}

.stem-preview__markdown :deep(.katex) {
  font-size: 1em;
}

.stem-preview__markdown :deep(.katex-display) {
  margin: 0;
  text-align: left;
}

.stem-preview__markdown :deep(.md-math-block) {
  overflow: hidden;
  padding: 0;
}

.stem-preview__fallback {
  color: var(--color-text-3);
  font-size: inherit;
  line-height: inherit;
}
</style>
