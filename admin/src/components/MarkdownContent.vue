<script setup lang="ts">
import { computed } from 'vue'
import 'katex/dist/katex.min.css'
import { renderMarkdown } from '../utils/markdown'

const props = withDefaults(
  defineProps<{
    content: string
    compact?: boolean
  }>(),
  { compact: false },
)

const rendered = computed(() => renderMarkdown(props.content))
</script>

<template>
  <!-- DOMPurify sanitizes this HTML in utils/markdown.ts -->
  <div
    class="md-content"
    :class="{ 'md-content--compact': compact }"
    v-html="rendered"
  />
</template>

<style scoped>
.md-content {
  overflow-wrap: anywhere;
  color: var(--adm-ink-2);
  font-size: 13px;
  line-height: 1.7;
}

.md-content :deep(> :first-child) {
  margin-top: 0;
}

.md-content :deep(> :last-child) {
  margin-bottom: 0;
}

.md-content :deep(p) {
  margin: 0 0 8px;
}

.md-content :deep(h1),
.md-content :deep(h2),
.md-content :deep(h3),
.md-content :deep(h4) {
  margin: 14px 0 6px;
  color: var(--adm-ink);
  font-weight: 650;
}

.md-content :deep(h1) {
  font-size: 18px;
}

.md-content :deep(h2) {
  font-size: 16px;
}

.md-content :deep(h3),
.md-content :deep(h4) {
  font-size: 14px;
}

.md-content :deep(ul),
.md-content :deep(ol) {
  margin: 0 0 8px;
  padding-left: 20px;
}

.md-content :deep(li + li) {
  margin-top: 4px;
}

.md-content :deep(a) {
  color: #1f5fd0;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.md-content :deep(code) {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--adm-surface-soft);
  font-family: var(--adm-mono);
  font-size: 12px;
}

.md-content :deep(pre) {
  max-height: 280px;
  overflow: auto;
  margin: 0 0 10px;
  padding: 12px;
  border-radius: var(--adm-radius-sm);
  background: #111826;
  color: #c7d2e4;
}

.md-content :deep(pre code) {
  padding: 0;
  background: transparent;
  color: inherit;
}

.md-content :deep(blockquote) {
  margin: 0 0 10px;
  padding: 6px 12px;
  border-left: 3px solid var(--adm-line-strong);
  color: var(--adm-ink-3);
}

.md-content :deep(table) {
  width: 100%;
  margin: 0 0 10px;
  border-collapse: collapse;
  font-size: 12px;
}

.md-content :deep(th),
.md-content :deep(td) {
  padding: 6px 8px;
  border: 1px solid var(--adm-line);
  text-align: left;
}

.md-content :deep(th) {
  background: var(--adm-surface-soft);
  color: var(--adm-ink);
}

.md-content :deep(img) {
  max-width: 100%;
}

.md-content :deep(.md-image-placeholder) {
  color: var(--adm-ink-3);
  font-size: 12px;
}

.md-content :deep(.katex-display) {
  margin: 8px 0;
  overflow-x: auto;
  overflow-y: hidden;
}

.md-content--compact {
  font-size: 12px;
  line-height: 1.6;
}

.md-content--compact :deep(p) {
  margin-bottom: 4px;
}
</style>
