<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Message } from '@arco-design/web-vue'
import ImageCropModal from '../../upload/ImageCropModal.vue'
import ImagePicker from '../../upload/ImagePicker.vue'
import MarkdownRenderer from '../../common/MarkdownRenderer.vue'
import MathEditor from '../MathEditor.vue'
import { createQuestion } from '../../../api/questions'
import { extractQuestions, uploadImage } from '../../../api/uploads'
import { normalizeApiError } from '../../../api/errors'
import { compressImageFile, MAX_UPLOAD_BYTES, validateImageFile } from '../../../utils/image'
import {
  canSelectImageItem,
  createImageItemDrafts,
  toImageQuestionPayload,
  validateImageItem,
} from '../../../utils/imageIntake'
import type { ImageItemDraft } from '../../../utils/imageIntake'
import type { QuestionCreateResult } from '../../../api/types'
import { questionTypeLabel } from '../../../utils/question'

type StageStatus = 'idle' | 'compressing' | 'uploading' | 'extracting' | 'ready' | 'empty' | 'error'

const props = defineProps<{ active: boolean }>()
const emit = defineEmits<{
  created: [results: QuestionCreateResult[]]
  'update:dirty': [dirty: boolean]
}>()

interface PickerHandle {
  requestGallery: () => void
}

const pickerRef = ref<PickerHandle>()
const status = ref<StageStatus>('idle')
const sourceFile = ref<File | null>(null)
const pendingSourceFile = ref<File | null>(null)
const previewUrl = ref('')
const uploadedPath = ref('')
const items = ref<ImageItemDraft[]>([])
const errorText = ref('')
const pickerError = ref('')
const saving = ref(false)
const cropVisible = ref(false)
const cropSource = ref<File | null>(null)
const editingKey = ref('')

const busy = computed(
  () =>
    status.value === 'compressing' || status.value === 'uploading' || status.value === 'extracting',
)
const selectedCount = computed(
  () => items.value.filter((item) => item.selected && !item.savedQuestion).length,
)
const hasUnsavedItems = computed(
  () => status.value === 'ready' && items.value.some((item) => !item.savedQuestion),
)

watch(hasUnsavedItems, (dirty) => emit('update:dirty', dirty), { immediate: true })
const BUSY_STEPS = ['压缩图片', '上传图片', '识别题干']
const statusText = computed(() => {
  if (status.value === 'compressing') return '正在处理图片'
  if (status.value === 'uploading') return '正在上传图片'
  if (status.value === 'extracting') return '正在识别题目'
  return ''
})
const busyStep = computed(() => {
  if (status.value === 'compressing') return 0
  if (status.value === 'uploading') return 1
  return 2
})
const busyProgress = computed(() => Math.min(94, (busyStep.value + 1) * 31))
const busyElapsed = ref(0)
const busyLogs = computed(() => {
  const logs: string[] = []
  if (busyStep.value >= 1) logs.push('图片已压缩')
  if (busyStep.value >= 2) logs.push('图片已上传')
  logs.push(`${statusText.value}…`)
  return logs
})

let busyClock: ReturnType<typeof setInterval> | null = null

function startBusyClock(): void {
  stopBusyClock()
  const startedAt = Date.now()
  busyElapsed.value = 0
  busyClock = setInterval(() => {
    busyElapsed.value = Math.floor((Date.now() - startedAt) / 1000)
  }, 250)
}

function stopBusyClock(): void {
  if (busyClock === null) return
  clearInterval(busyClock)
  busyClock = null
}

watch(status, (next, previous) => {
  const busyStatuses = ['compressing', 'uploading', 'extracting']
  if (busyStatuses.includes(next) && !busyStatuses.includes(previous ?? '')) {
    startBusyClock()
  } else if (!busyStatuses.includes(next)) {
    stopBusyClock()
  }
})

async function holdBusyTransition(startedAt: number): Promise<void> {
  const remaining = 1800 - (Date.now() - startedAt)
  if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining))
}

function revokePreview(): void {
  if (!previewUrl.value) return
  URL.revokeObjectURL(previewUrl.value)
  previewUrl.value = ''
}

function resetSession(): void {
  revokePreview()
  uploadedPath.value = ''
  items.value = []
  errorText.value = ''
  editingKey.value = ''
  status.value = 'idle'
}

function handleSelect(file: File): void {
  pickerError.value = ''
  const validationError = validateImageFile(file)
  if (validationError) {
    pickerError.value = validationError
    return
  }
  pendingSourceFile.value = file
  cropSource.value = file
  cropVisible.value = true
}

function handleCropCancel(): void {
  cropVisible.value = false
  pendingSourceFile.value = null
}

function handleCropConfirm(file: File): void {
  cropVisible.value = false
  if (pendingSourceFile.value) {
    sourceFile.value = pendingSourceFile.value
    pendingSourceFile.value = null
  }
  void processFile(file)
}

let processToken = 0

function cancelProcess(): void {
  processToken += 1
  resetSession()
}

function replaceImage(): void {
  if (busy.value) cancelProcess()
  pickerRef.value?.requestGallery()
}

function reopenCrop(): void {
  if (!sourceFile.value) {
    replaceImage()
    return
  }
  cropSource.value = sourceFile.value
  cropVisible.value = true
}

async function processFile(file: File): Promise<void> {
  if (saving.value) return

  const token = ++processToken
  resetSession()
  const startedAt = Date.now()
  previewUrl.value = URL.createObjectURL(file)
  status.value = 'compressing'

  let compressed: Awaited<ReturnType<typeof compressImageFile>>
  try {
    compressed = await compressImageFile(file)
  } catch (cause) {
    if (token !== processToken) return
    errorText.value = cause instanceof Error ? cause.message : '图片处理失败，请换一张重试'
    status.value = 'error'
    return
  }
  if (token !== processToken) return
  if (compressed.file.size > MAX_UPLOAD_BYTES) {
    errorText.value = '图片仍然过大，请重新裁剪或换一张图片。'
    status.value = 'error'
    return
  }

  status.value = 'uploading'

  try {
    const upload = await uploadImage(compressed.file)
    if (token !== processToken) return
    uploadedPath.value = upload.image_path
  } catch (cause) {
    if (token !== processToken) return
    errorText.value = `图片上传失败：${normalizeApiError(cause).message}`
    status.value = 'error'
    return
  }

  status.value = 'extracting'
  try {
    const result = await extractQuestions(uploadedPath.value, '待分析')
    await holdBusyTransition(startedAt)
    if (token !== processToken) return
    if (result.questions.length === 0) {
      items.value = []
      status.value = 'empty'
      return
    }
    items.value = createImageItemDrafts(result)
    status.value = 'ready'
  } catch (cause) {
    if (token !== processToken) return
    errorText.value = `识别失败：${normalizeApiError(cause).message}`
    status.value = 'error'
  }
}

function toggleEdit(item: ImageItemDraft): void {
  editingKey.value = editingKey.value === item.key ? '' : item.key
}

async function handleConfirm(): Promise<void> {
  if (saving.value || busy.value) return
  const targets = items.value.filter((item) => item.selected && !item.savedQuestion)
  if (targets.length === 0) {
    Message.warning(
      items.value.some((item) => item.selected && item.savedQuestion)
        ? '所选题目已经保存，不会重复提交'
        : '至少勾选一道题',
    )
    return
  }
  if (!uploadedPath.value) {
    errorText.value = '图片还没有上传成功，请重新识别'
    status.value = 'error'
    return
  }

  for (const item of targets) {
    const error = validateImageItem(item)
    if (error) {
      const position = items.value.indexOf(item) + 1
      Message.error(`第 ${position} 道题还不能保存：${error}`)
      return
    }
  }

  saving.value = true
  const results: QuestionCreateResult[] = []
  let failed = 0

  for (const item of targets) {
    try {
      const payload = toImageQuestionPayload(item, '待分析', uploadedPath.value)
      const result = await createQuestion(payload)
      item.savedQuestion = result.question
      item.selected = false
      results.push(result)
    } catch (cause) {
      failed += 1
      item.saveError = normalizeApiError(cause).message
    }
  }

  saving.value = false

  if (results.length > 0) {
    Message.success(
      results.length === 1
        ? '题目已保存，开始分析'
        : `已保存 ${results.length} 道题，正在逐题分析`,
    )
    emit('created', results)
  }
  if (failed > 0) {
    Message.warning(`${failed} 道题保存失败，请检查后重试`)
  }
}

onBeforeUnmount(() => {
  emit('update:dirty', false)
  stopBusyClock()
  revokePreview()
})
</script>

<template>
  <div class="image-stage">
    <div
      v-show="status === 'idle' || status === 'error' || status === 'empty'"
      class="image-entry"
    >
      <ImagePicker
        ref="pickerRef"
        :active="props.active"
        :disabled="saving"
        :error="pickerError"
        @select="handleSelect"
      />
      <p v-if="errorText" class="image-entry__error" role="alert">{{ errorText }}</p>
      <p v-else-if="status === 'empty'" class="image-entry__empty">
        没有识别出题目。换一张更清晰、包含完整题目的图片试试。
      </p>
    </div>

    <div v-if="busy" class="image-busy" role="status" aria-live="polite">
      <div class="image-busy__side">
        <p class="image-busy__state"><i aria-hidden="true"></i>RECOGNIZING</p>
        <p class="image-busy__percent">{{ busyProgress }}<small>%</small></p>
        <p class="image-busy__elapsed">已用 {{ busyElapsed }} 秒</p>
        <div v-if="previewUrl" class="image-busy__preview">
          <img :src="previewUrl" alt="正在识别的题目图片" />
          <span class="image-busy__scan" aria-hidden="true"></span>
        </div>
        <button class="btn btn--outline image-busy__retry" type="button" @click="replaceImage">
          重新选择
        </button>
      </div>

      <div class="image-busy__body">
        <div class="image-busy__meter" aria-hidden="true">
          <i :style="{ width: `${busyProgress}%` }"></i>
        </div>
        <ol class="image-busy__steps">
          <li
            v-for="(step, index) in BUSY_STEPS"
            :key="step"
            :class="{ 'is-done': index < busyStep, 'is-active': index === busyStep }"
          >
            <span class="image-busy__dot" aria-hidden="true">
              {{ index < busyStep ? '✓' : '' }}
            </span>
            <span class="image-busy__step">{{ step }}</span>
            <span class="image-busy__meta">
              {{ index < busyStep ? '完成' : index === busyStep ? '进行中…' : '等待' }}
            </span>
          </li>
        </ol>
        <p class="image-busy__note">
          <b>正在识别。</b>完成后会先裁剪出题目范围，再逐条核对 AI 提取的题干。
        </p>
        <div class="image-busy__log">
          <div v-for="line in busyLogs" :key="line">{{ line }}</div>
        </div>
      </div>
    </div>

    <template v-else-if="status === 'ready'">
      <div class="image-result">
        <div class="image-result__preview">
          <img v-if="previewUrl" :src="previewUrl" alt="已上传的题目图片" />
        </div>
        <div class="image-result__meta">
          <p class="image-result__title">识别到 {{ items.length }} 道题</p>
          <p class="image-result__hint">勾选要保存的题目；题干可以点「编辑」逐条核对。</p>
        </div>
        <div class="image-result__actions">
          <button class="btn btn--outline" type="button" @click="replaceImage">重新选择</button>
          <button class="btn btn--outline" type="button" @click="reopenCrop">重新裁剪</button>
          <button
            class="btn btn--primary"
            type="button"
            :disabled="saving || selectedCount === 0"
            @click="handleConfirm"
          >
            {{ saving ? '保存中…' : `确认并分析（${selectedCount}）` }}
          </button>
        </div>
      </div>

      <div class="image-items">
        <article
          v-for="(item, index) in items"
          :key="item.key"
          class="image-item"
          :class="{ 'is-selected': item.selected, 'is-incomplete': item.incomplete }"
        >
          <header class="image-item__head">
            <span class="image-item__no" aria-hidden="true">
              {{ String(index + 1).padStart(2, '0') }}
            </span>
            <span class="image-item__type">{{ questionTypeLabel(item.question_type) }}</span>
            <span v-if="item.savedQuestion" class="image-item__state">已保存</span>
            <span v-else-if="item.incomplete" class="image-item__state is-warning">需检查</span>
            <span v-else class="image-item__state">可保存</span>
            <label class="image-item__select">
              <input
                v-model="item.selected"
                type="checkbox"
                :disabled="!canSelectImageItem(item)"
              />
              加入
            </label>
          </header>

          <div v-if="editingKey !== item.key" class="image-item__preview">
            <MarkdownRenderer :content="item.content_md" />
          </div>
          <MathEditor
            v-else
            v-model="item.content_md"
            class="image-item__editor"
            placeholder="核对并修改题干，公式用 $...$ 包住"
          />

          <div class="image-item__warnings">
            <span v-for="warning in item.warnings" :key="warning" class="image-item__warning">
              {{ warning }}
            </span>
            <span v-if="item.saveError" class="image-item__warning is-error">{{
              item.saveError
            }}</span>
          </div>

          <footer class="image-item__foot">
            <span class="image-item__hint">
              {{
                item.incomplete
                  ? '信息不完整，请核对题干或题型后再勾选。'
                  : '核对无误后勾选「加入」。'
              }}
            </span>
            <button class="image-item__edit" type="button" @click="toggleEdit(item)">
              {{ editingKey === item.key ? '完成' : '编辑题干' }}
            </button>
          </footer>
        </article>
      </div>

      <div class="image-submit">
        <p class="image-submit__note">
          已选 <b>{{ selectedCount }}</b> 条；确认后为每道题入库并独立分析，完成后逐题展示答案与解析。
        </p>
        <button
          class="btn btn--primary"
          type="button"
          :disabled="saving || selectedCount === 0"
          @click="handleConfirm"
        >
          {{ saving ? '保存中…' : '确认并分析' }}
        </button>
      </div>
    </template>

    <ImageCropModal
      :visible="cropVisible"
      :file="cropSource"
      @cancel="handleCropCancel"
      @confirm="handleCropConfirm"
    />
  </div>
</template>

<style scoped>
.image-stage {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.image-entry {
  padding: 18px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
}

.image-entry :deep(.dropzone) {
  justify-content: center;
  min-height: 190px;
  border: 1px dashed var(--color-border-strong);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}

.image-entry__error {
  margin: 10px 0 0;
  color: var(--color-danger-text);
  font-size: 12px;
}

.image-entry__empty {
  margin: 10px 0 0;
  color: var(--color-warning-text);
  font-size: 12px;
}

.image-busy {
  display: grid;
  grid-template-columns: 208px minmax(0, 1fr);
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
}

.image-busy__side {
  display: flex;
  flex-direction: column;
  padding: 18px;
  border-right: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
}

.image-busy__state {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.1em;
}

.image-busy__state i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-primary);
  box-shadow: 0 0 0 4px var(--color-primary-soft);
}

.image-busy__percent {
  margin: 14px 0 0;
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: 34px;
  line-height: 40px;
  font-weight: 650;
  letter-spacing: -0.03em;
}

.image-busy__percent small {
  color: var(--color-text-3);
  font-family: var(--font-sans);
  font-size: 12px;
  font-weight: 400;
  letter-spacing: 0;
}

.image-busy__elapsed {
  margin: 2px 0 0;
  color: var(--color-text-3);
  font-size: 12px;
}

.image-busy__preview {
  position: relative;
  height: 104px;
  margin-top: 14px;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
}

.image-busy__preview img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.image-busy__retry {
  width: 100%;
  margin-top: 12px;
}

.image-busy__scan {
  position: absolute;
  right: 0;
  left: 0;
  height: 2px;
  background: linear-gradient(90deg, transparent, var(--color-primary), transparent);
  box-shadow: 0 0 12px var(--color-primary);
  animation: image-scan 1.6s ease-in-out infinite;
}

@keyframes image-scan {
  0% {
    top: 8%;
    opacity: 0.2;
  }
  50% {
    top: 88%;
    opacity: 1;
  }
  100% {
    top: 8%;
    opacity: 0.2;
  }
}

.image-busy__body {
  padding: 18px 20px;
}

.image-busy__meter {
  height: 6px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--color-border);
}

.image-busy__meter i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--color-primary) 0%, #4f87ff 100%);
  transition: width 0.35s ease;
}

.image-busy__steps {
  margin: 16px 0 0;
  padding: 0;
  list-style: none;
}

.image-busy__steps li {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr) auto;
  gap: 4px 10px;
  align-items: baseline;
  padding: 9px 0;
  border-top: 1px dashed var(--color-border);
  color: var(--color-text-3);
  font-size: 13px;
}

.image-busy__steps li:first-child {
  border-top: 0;
}

.image-busy__dot {
  display: grid;
  place-items: center;
  align-self: center;
  width: 14px;
  height: 14px;
  border: 1px solid var(--color-border-strong);
  border-radius: 50%;
  color: transparent;
  font-size: 9px;
  line-height: 1;
}

.image-busy__step {
  color: var(--color-text-2);
}

.image-busy__steps li.is-done .image-busy__dot {
  border-color: var(--color-success-border);
  background: var(--color-success-soft);
  color: var(--color-success-text);
}

.image-busy__steps li.is-done .image-busy__step {
  color: var(--color-text-1);
}

.image-busy__steps li.is-active .image-busy__dot {
  border-color: var(--color-primary);
  background: var(--color-primary);
  box-shadow: 0 0 0 4px var(--color-primary-soft);
}

.image-busy__steps li.is-active .image-busy__step {
  color: var(--color-text-1);
  font-weight: 600;
}

.image-busy__steps li.is-active .image-busy__meta {
  color: var(--color-primary);
}

.image-busy__meta {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
}

.image-busy__note {
  margin: 14px 0 0;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 19px;
}

.image-busy__note b {
  margin-right: 4px;
  color: var(--color-text-1);
  font-weight: 600;
}

.image-busy__log {
  margin: 14px 0 0;
  padding: 12px 14px;
  border-left: 2px solid var(--color-primary-border);
  background: var(--color-primary-softer);
  color: var(--color-text-2);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 20px;
}

.image-result {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface-subtle);
}

.image-result__preview {
  flex: none;
  width: 64px;
  height: 48px;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
}

.image-result__preview img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.image-result__title {
  margin: 0;
  color: var(--color-text-1);
  font-size: 13px;
  font-weight: 650;
}

.image-result__hint {
  margin: 2px 0 0;
  color: var(--color-text-3);
  font-size: 11px;
}

.image-result__actions {
  display: flex;
  gap: 8px;
  margin-left: auto;
}

.image-items {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.image-item {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  overflow: hidden;
}

.image-item.is-selected {
  border-color: var(--color-primary-border);
}

.image-item__head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
}

.image-item__no {
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.image-item__type {
  color: var(--color-text-2);
  font-size: 12px;
}

.image-item__state {
  padding: 0 8px;
  border: 1px solid var(--color-success-border);
  border-radius: 999px;
  background: var(--color-success-soft);
  color: var(--color-success-text);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 18px;
}

.image-item__state.is-warning {
  border-color: var(--color-warning-border);
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

.image-item__select {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  color: var(--color-text-2);
  font-size: 12px;
  cursor: pointer;
}

.image-item__preview {
  padding: 16px 18px;
  color: var(--color-text-1);
  font-size: 14px;
  line-height: 25px;
}

.image-item__editor {
  padding: 12px 14px 14px;
}

.image-item__editor :deep(.math-editor__surface),
.image-item__editor :deep(.math-editor__body) {
  min-height: 150px;
}

.image-item__warnings {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 0 18px 12px;
}

.image-item__warning {
  padding: 0 8px;
  border: 1px solid var(--color-warning-border);
  border-radius: var(--radius-sm);
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  font-size: 11px;
  line-height: 20px;
}

.image-item__warning.is-error {
  border-color: var(--color-danger-border);
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
}

.image-item__foot {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  border-top: 1px solid var(--color-border);
}

.image-item__hint {
  color: var(--color-text-3);
  font-size: 11px;
}

.image-item__edit {
  margin-left: auto;
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
  color: var(--color-text-2);
  font-size: 12px;
  cursor: pointer;
}

.image-item__edit:hover {
  border-color: var(--color-primary-border);
  color: var(--color-primary);
}

.image-submit {
  position: sticky;
  bottom: 12px;
  z-index: 2;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border: 1px solid var(--color-primary-border);
  border-left: 2px solid var(--color-primary);
  border-radius: var(--radius-sm);
  background: var(--color-primary-softer);
}

.image-submit__note {
  margin: 0;
  color: var(--color-text-2);
  font-size: 12px;
  line-height: 19px;
}

.image-submit__note b {
  color: var(--color-text-1);
}

.image-submit .btn {
  margin-left: auto;
}

.image-result,
.image-items {
  animation: image-in 0.18s ease-out;
}

@keyframes image-in {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (max-width: 767px) {
  .image-busy {
    grid-template-columns: 1fr;
  }

  .image-busy__side {
    border-right: 0;
    border-bottom: 1px solid var(--color-border);
  }

  .image-busy__preview {
    height: 140px;
  }
}
</style>
