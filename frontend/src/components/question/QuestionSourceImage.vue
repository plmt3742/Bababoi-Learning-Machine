<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { IconClose, IconEye } from '@arco-design/web-vue/es/icon'
import apiClient from '../../api/client'

const props = withDefaults(
  defineProps<{
    imagePath: string
    label?: string
  }>(),
  { label: '原始图片' },
)

const objectUrl = ref('')
const loading = ref(false)
const failed = ref(false)
const expanded = ref(false)

let requestId = 0

function revoke(): void {
  if (!objectUrl.value) return
  URL.revokeObjectURL(objectUrl.value)
  objectUrl.value = ''
}

async function load(): Promise<void> {
  // 先递增再判断空路径：清空 imagePath 时，上一张图的 in-flight 响应
  // 不能因为 requestId 没变而把旧 blob 写回来。
  const current = ++requestId
  revoke()
  failed.value = false
  const path = props.imagePath.trim()
  if (!path) {
    loading.value = false
    return
  }

  loading.value = true
  try {
    const { data } = await apiClient.get<Blob>(`/${path.replace(/^\/+/, '')}`, {
      responseType: 'blob',
    })
    if (current !== requestId) return
    objectUrl.value = URL.createObjectURL(data)
  } catch {
    if (current !== requestId) return
    failed.value = true
  } finally {
    if (current === requestId) loading.value = false
  }
}

watch(() => props.imagePath, load, { immediate: true })
onBeforeUnmount(() => {
  requestId += 1
  revoke()
})
</script>

<template>
  <figure class="source-image">
    <button
      v-if="objectUrl"
      class="source-image__frame"
      type="button"
      :aria-label="`查看${label}大图`"
      @click="expanded = true"
    >
      <img :src="objectUrl" :alt="label" />
    </button>
    <div v-else class="source-image__frame is-placeholder">
      <span v-if="loading" class="source-image__state">图片加载中…</span>
      <span v-else-if="failed" class="source-image__state is-error">原图加载失败</span>
    </div>

    <figcaption class="source-image__caption">
      <span>{{ label }}</span>
      <button v-if="objectUrl" class="source-image__open" type="button" @click="expanded = true">
        <IconEye aria-hidden="true" />
        查看大图
      </button>
    </figcaption>

    <Teleport to="body">
      <div
        v-if="expanded && objectUrl"
        class="source-image__overlay"
        role="dialog"
        aria-modal="true"
        :aria-label="label"
      >
        <button
          class="source-image__close"
          type="button"
          aria-label="关闭"
          @click="expanded = false"
        >
          <IconClose aria-hidden="true" />
        </button>
        <img :src="objectUrl" :alt="label" @click="expanded = false" />
      </div>
    </Teleport>
  </figure>
</template>

<style scoped>
.source-image {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
}

.source-image__frame {
  display: block;
  align-self: center;
  width: fit-content;
  max-width: 100%;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface-subtle);
  cursor: zoom-in;
}

.source-image__frame img {
  display: block;
  width: auto;
  max-width: 100%;
  max-height: 220px;
  object-fit: contain;
}

.source-image__frame.is-placeholder {
  display: grid;
  place-items: center;
  width: 100%;
  min-height: 96px;
  cursor: default;
}

.source-image__state {
  color: var(--color-text-3);
  font-size: 12px;
}

.source-image__state.is-error {
  color: var(--color-danger-text);
}

.source-image__caption {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.04em;
}

.source-image__open {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-text-3);
  font-family: var(--font-sans);
  font-size: 11px;
  letter-spacing: 0;
  cursor: pointer;
}

.source-image__open:hover {
  color: var(--color-primary);
}

.source-image__open svg {
  width: 12px;
  height: 12px;
}

.source-image__overlay {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: grid;
  place-items: center;
  padding: 40px;
  background: rgba(15, 23, 42, 0.72);
  cursor: zoom-out;
}

.source-image__overlay img {
  max-width: min(100%, 1100px);
  max-height: calc(100vh - 80px);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
}

.source-image__close {
  position: absolute;
  top: 18px;
  right: 18px;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 1px solid rgba(255, 255, 255, 0.4);
  border-radius: 50%;
  background: rgba(15, 23, 42, 0.5);
  color: #fff;
  cursor: pointer;
}

.source-image__close svg {
  width: 16px;
  height: 16px;
}
</style>
