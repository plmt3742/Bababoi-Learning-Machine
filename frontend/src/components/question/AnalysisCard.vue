<script setup lang="ts">
import { computed } from 'vue'
import type { Analysis } from '../../api/types'
import MarkdownRenderer from '../common/MarkdownRenderer.vue'
import { difficultyLabel } from '../../utils/question'

const props = withDefaults(
  defineProps<{
    analysis: Analysis | null
    pending?: boolean
    failed?: boolean
    canceled?: boolean
    reanalyzing?: boolean
  }>(),
  {
    pending: false,
    failed: false,
    canceled: false,
    reanalyzing: false,
  },
)

const emit = defineEmits<{ reanalyze: [] }>()

const difficultyText = computed(() => difficultyLabel(props.analysis?.difficulty))
const knowledgePoints = computed(() => props.analysis?.knowledge_points ?? [])
</script>

<template>
  <div class="analysis">
    <p v-if="pending" class="analysis-note">
      AI 正在分析这道题，完成后会自动更新考点、错误原因与解题摘要。
    </p>

    <template v-else-if="failed">
      <p class="analysis-note analysis-note--error">
        分析任务没有成功完成，请在右侧「处理进度」中重试，或直接查看原题与答案。
      </p>
      <div class="analysis-actions">
        <button
          class="btn btn--outline btn--sm"
          type="button"
          :disabled="reanalyzing"
          :aria-busy="reanalyzing"
          @click="emit('reanalyze')"
        >
          {{ reanalyzing ? '提交中…' : '重新分析' }}
        </button>
      </div>
    </template>

    <template v-else-if="canceled">
      <p class="analysis-note analysis-note--quiet">分析任务已取消，可重新开始。</p>
      <div class="analysis-actions">
        <button
          class="btn btn--outline btn--sm"
          type="button"
          :disabled="reanalyzing"
          :aria-busy="reanalyzing"
          @click="emit('reanalyze')"
        >
          {{ reanalyzing ? '提交中…' : '重新分析' }}
        </button>
      </div>
    </template>

    <template v-else-if="!analysis">
      <p class="analysis-note analysis-note--quiet">暂无分析结果。</p>
      <div class="analysis-actions">
        <button
          class="btn btn--outline btn--sm"
          type="button"
          :disabled="reanalyzing"
          :aria-busy="reanalyzing"
          @click="emit('reanalyze')"
        >
          {{ reanalyzing ? '提交中…' : '重新分析' }}
        </button>
      </div>
    </template>

    <template v-else>
      <div class="analysis-layout">
        <div class="analysis-facts">
          <div class="fact">
            <span class="fact__label">考点类型</span>
            <p class="fact__value">{{ analysis.topic_type || '—' }}</p>
          </div>
          <div class="fact">
            <span class="fact__label">难度</span>
            <p class="fact__value">{{ difficultyText }}</p>
          </div>
          <div class="fact">
            <span class="fact__label">知识点</span>
            <div v-if="knowledgePoints.length" class="fact__tags">
              <span v-for="point in knowledgePoints" :key="point" class="fact__tag">{{
                point
              }}</span>
            </div>
            <p v-else class="fact__value">—</p>
          </div>
        </div>

        <div class="analysis-notes">
          <div v-if="analysis.error_reasons.length" class="analysis-block">
            <p class="analysis-block__label">错误原因<span aria-hidden="true">Error</span></p>
            <ol class="reasons">
              <li v-for="(reason, index) in analysis.error_reasons" :key="index">
                <MarkdownRenderer :content="reason" compact />
              </li>
            </ol>
          </div>

          <div v-if="analysis.solution_summary" class="analysis-block">
            <p class="analysis-block__label">解题摘要<span aria-hidden="true">Summary</span></p>
            <div class="solution">
              <MarkdownRenderer :content="analysis.solution_summary" />
            </div>
          </div>

          <p class="ai-foot">由 AI 生成，请结合教材推导核对。</p>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.analysis {
  min-width: 0;
}

.analysis-layout {
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}

.analysis-facts {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
  padding-right: 22px;
  border-right: 1px solid var(--color-border);
}

.fact {
  min-width: 0;
}

.fact__label {
  display: block;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 18px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.fact__value {
  margin: 3px 0 0;
  color: var(--color-text-1);
  font-size: 16px;
  line-height: 24px;
  font-weight: 650;
  overflow-wrap: anywhere;
}

.fact__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 5px;
}

.fact__tag {
  padding: 0 7px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface);
  color: var(--color-text-3);
  font-size: 11px;
  line-height: 18px;
  white-space: nowrap;
}

.analysis-notes {
  min-width: 0;
}

.analysis-note {
  padding: 10px 14px;
  border-left: 2px solid var(--color-primary);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  background: var(--color-primary-softer);
  color: var(--color-text-2);
  font-size: 13px;
  line-height: 21px;
  text-wrap: pretty;
}

.analysis-note--error {
  border-left-color: var(--color-danger);
  background: var(--color-danger-soft);
}

.analysis-note--quiet {
  border-left-color: var(--color-border-strong);
  background: var(--color-surface-subtle);
  color: var(--color-text-3);
}

.analysis-actions {
  margin-top: 12px;
}

.analysis-block + .analysis-block {
  margin-top: 18px;
  padding-top: 16px;
  border-top: 1px solid var(--color-border);
}

.analysis-block__label {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 9px;
  color: var(--color-text-1);
  font-size: 13px;
  line-height: 22px;
  font-weight: 650;
}

.analysis-block__label span {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 500;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.reasons {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin: 0;
  padding: 0;
  list-style: none;
  counter-reset: reason;
}

.reasons li {
  position: relative;
  padding-left: 28px;
  color: var(--color-text-2);
  font-size: 14px;
  line-height: 24px;
}

.reasons li::before {
  counter-increment: reason;
  content: counter(reason, decimal-leading-zero);
  position: absolute;
  top: 0;
  left: 0;
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  line-height: 24px;
  letter-spacing: 0.04em;
}

.reasons :deep(.markdown-renderer) {
  color: var(--color-text-2);
  font-size: 14px;
  line-height: 24px;
}

.reasons :deep(.markdown-renderer p) {
  margin-bottom: 0;
}

.solution {
  padding: 12px 16px;
  border-left: 2px solid var(--color-primary);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  background: var(--color-primary-softer);
  color: var(--color-text-2);
}

.solution :deep(.markdown-renderer) {
  color: var(--color-text-2);
  font-size: 14px;
  line-height: 25px;
}

.ai-foot {
  margin-top: 18px;
  padding-top: 10px;
  border-top: 1px solid var(--color-border);
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 18px;
  letter-spacing: 0.04em;
}

@media (max-width: 900px) {
  .analysis-layout {
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
  }

  .analysis-facts {
    flex-direction: row;
    flex-wrap: wrap;
    gap: 14px 28px;
    padding: 0 0 14px;
    border-right: 0;
    border-bottom: 1px solid var(--color-border);
  }
}
</style>
