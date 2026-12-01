<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import * as THREE from 'three'
import type { ShelfBook } from '../../utils/questionBooks'
import { buildNotebook, type NotebookHandle } from '../../utils/notebook'
import { masteryStatusLabel } from '../../utils/question'
import { parseApiTime } from '../../utils/time'
import { statusChipSpec } from '../../utils/statusChip'
import StatusChip from '../common/StatusChip.vue'
import MarkdownRenderer from '../common/MarkdownRenderer.vue'

const props = defineProps<{ book: ShelfBook }>()
const emit = defineEmits<{ create: [] }>()

const visualRef = ref<HTMLDivElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const opened = ref(false)

const masteredWidth = computed(() => segmentWidth(props.book.mastered))
const reviewingWidth = computed(() => segmentWidth(props.book.reviewing))
const unmasteredWidth = computed(() => segmentWidth(props.book.unmastered))
const lastLabel = computed(() =>
  props.book.latest ? formatRecentTime(props.book.latest.created_at) : '暂无记录',
)
const recentTime = computed(() =>
  props.book.latest ? formatRecentTime(props.book.latest.created_at) : '',
)

function segmentWidth(count: number): string {
  const total = props.book.count
  return total ? `${(count / total) * 100}%` : '0%'
}

function formatRecentTime(value: string): string {
  const date = parseApiTime(value)
  if (Number.isNaN(date.getTime())) return value
  const pad = (part: number): string => String(part).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let group: THREE.Group | null = null
let resizeObserver: ResizeObserver | null = null
let intersectionObserver: IntersectionObserver | null = null
let raf = 0
let started = false
const clock = new THREE.Clock()
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
const targetRot = { x: -0.34, y: 0 }
const currentRot = { x: -0.34, y: 0 }
let targetScale = 1.1
let currentScale = 1.1
let targetOpen = 0
let currentOpen = 0
let notebookHandle: NotebookHandle | null = null

function disposeScene(root: THREE.Object3D): void {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (mesh.geometry) mesh.geometry.dispose()
    const material = mesh.material
    const materials = Array.isArray(material) ? material : material ? [material] : []
    for (const entry of materials) {
      for (const value of Object.values(entry)) {
        if (value instanceof THREE.Texture) value.dispose()
      }
      entry.dispose()
    }
  })
}

function buildScene(): void {
  if (!canvasRef.value) return
  teardownScene()
  started = true

  renderer = new THREE.WebGLRenderer({
    canvas: canvasRef.value,
    antialias: true,
    alpha: true,
    powerPreference: 'low-power',
  })
  renderer.setPixelRatio(Math.min(3, Math.max(2.5, window.devicePixelRatio || 1)))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.setClearAlpha(0)

  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100)
  camera.position.set(0.55, 0.4, 6.4)
  camera.lookAt(0, -0.02, 0)

  group = new THREE.Group()
  group.rotation.y = targetRot.x
  group.rotation.x = targetRot.y
  group.scale.setScalar(targetScale)
  scene.add(group)

  const book = props.book
  notebookHandle = buildNotebook(
    {
      title: book.title,
      sub: book.sub,
      count: book.count,
      due: book.due,
      cover: book.cover,
      accent: book.accent,
      ribbon: book.ribbon,
    },
    { anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) },
  )
  group.add(notebookHandle.group)

  const resize = (): void => {
    const canvas = canvasRef.value
    if (!canvas || !renderer || !camera) return
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (!width || !height) return
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }
  resizeObserver?.disconnect()
  resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(canvasRef.value)
  resize()

  animate()
}

function teardownScene(): void {
  if (raf) cancelAnimationFrame(raf)
  raf = 0
  resizeObserver?.disconnect()
  resizeObserver = null
  if (scene) {
    disposeScene(scene)
    scene = null
  }
  notebookHandle = null
  group = null
  camera = null
  if (renderer) {
    renderer.dispose()
    renderer = null
  }
}

function animate(): void {
  raf = requestAnimationFrame(animate)
  if (!renderer || !scene || !camera || !group) return

  const dt = Math.min(clock.getDelta(), 0.05)
  const t = performance.now()
  const idle = reduceMotion ? 0 : Math.sin(t * 0.0006) * 0.05
  const ease = 1 - Math.exp(-dt * 7)
  currentRot.x += (targetRot.x + idle - currentRot.x) * ease
  currentRot.y += (targetRot.y - currentRot.y) * ease
  currentScale += (targetScale - currentScale) * ease
  currentOpen += (targetOpen - currentOpen) * (1 - Math.exp(-dt * 6))
  notebookHandle?.setOpen(currentOpen)

  group.rotation.y = currentRot.x
  group.rotation.x = currentRot.y - currentOpen * 0.12
  group.scale.setScalar(currentScale)
  renderer.render(scene, camera)
}

function handlePointerMove(event: PointerEvent): void {
  const rect = visualRef.value?.getBoundingClientRect()
  if (!rect) return
  const x = (event.clientX - rect.left) / rect.width - 0.5
  const y = (event.clientY - rect.top) / rect.height - 0.5
  targetRot.x = -0.34 + x * 0.42
  targetRot.y = y * 0.28
}

function handlePointerLeave(): void {
  targetRot.x = -0.34
  targetRot.y = 0
}

function toggleOpen(): void {
  opened.value = !opened.value
  targetOpen = opened.value ? 1 : 0
  targetScale = opened.value ? 0.98 : 1.1
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !opened.value) return
  opened.value = false
  targetOpen = 0
  targetScale = 1.1
}

watch(
  () => props.book.key,
  async () => {
    opened.value = false
    targetOpen = 0
    currentOpen = 0
    targetScale = 1.1
    currentScale = 1.1
    targetRot.x = -0.34
    targetRot.y = 0
    await nextTick()
    if (started) buildScene()
  },
)

onMounted(() => {
  window.addEventListener('keydown', handleKeydown)
  const visual = visualRef.value
  if (!visual) return

  if (typeof IntersectionObserver === 'undefined') {
    buildScene()
    return
  }
  intersectionObserver = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        buildScene()
        intersectionObserver?.disconnect()
        intersectionObserver = null
      }
    },
    { rootMargin: '120px' },
  )
  intersectionObserver.observe(visual)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
  intersectionObserver?.disconnect()
  intersectionObserver = null
  teardownScene()
})
</script>

<template>
  <section class="detail" aria-labelledby="question-book-detail-title">
    <svg class="detail__defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <filter
          id="qb-detail-ink"
          x="-10%"
          y="-10%"
          width="120%"
          height="120%"
          color-interpolation-filters="sRGB"
        >
          <feComponentTransfer in="SourceAlpha" result="hard">
            <feFuncA type="linear" slope="12" intercept="-5.5" />
          </feComponentTransfer>
          <feMorphology in="hard" operator="dilate" radius="4" result="shape" />
          <feFlood flood-color="#1b1f24" flood-opacity="0.98" result="ink" />
          <feComposite in="ink" in2="shape" operator="in" result="line" />
          <feGaussianBlur in="line" stdDeviation="0.35" result="soft" />
          <feMerge>
            <feMergeNode in="soft" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
    </svg>
    <div
      ref="visualRef"
      class="detail__visual"
      :class="{ 'is-open': opened }"
      role="button"
      tabindex="0"
      :aria-pressed="opened"
      :aria-label="opened ? '合上这本错题本' : '翻开这本错题本'"
      @pointermove="handlePointerMove"
      @pointerleave="handlePointerLeave"
      @click="toggleOpen"
      @keydown.enter.prevent="toggleOpen"
      @keydown.space.prevent="toggleOpen"
    >
      <canvas ref="canvasRef" aria-hidden="true"></canvas>
    </div>

    <div class="detail__body">
      <div class="detail__top">
        <div>
          <p class="detail__eyebrow">02 · 当前错题本</p>
          <h2 id="question-book-detail-title">{{ book.title }}</h2>
        </div>
        <span class="detail__count"><b>{{ book.count }}</b> 道错题</span>
      </div>

      <div class="detail__metrics">
        <span class="detail__metric"><b>{{ book.due }}</b><small>待复习</small></span>
        <span class="detail__metric"><b>{{ book.rate }}%</b><small>掌握率</small></span>
        <span class="detail__metric"><b>{{ book.mastered }}</b><small>已掌握</small></span>
        <span class="detail__metric detail__metric--last">
          <small>最近录入</small><b>{{ lastLabel }}</b>
        </span>
      </div>

      <div class="detail__mastery">
        <div
          class="detail__bar"
          role="img"
          :aria-label="`已掌握 ${book.mastered} 道，复习中 ${book.reviewing} 道，未掌握 ${book.unmastered} 道`"
        >
          <i class="is-mastered" :style="{ width: masteredWidth }"></i>
          <i class="is-reviewing" :style="{ width: reviewingWidth }"></i>
          <i class="is-unmastered" :style="{ width: unmasteredWidth }"></i>
        </div>
        <div class="detail__legend">
          <span><i class="is-mastered" aria-hidden="true"></i>已掌握</span>
          <span><i class="is-reviewing" aria-hidden="true"></i>复习中</span>
          <span><i class="is-unmastered" aria-hidden="true"></i>未掌握</span>
        </div>
      </div>

      <RouterLink
        v-if="book.latest"
        :to="`/questions/${book.latest.id}`"
        class="detail__recent"
        :aria-label="`查看最近一道错题：${book.latest.excerpt}`"
      >
        <div class="detail__recent-head">
          <span>最近一道题</span>
          <time :datetime="book.latest.created_at">{{ recentTime }}</time>
        </div>
        <div class="detail__stem">
          <MarkdownRenderer :content="book.latest.excerpt" />
        </div>
        <div class="detail__recent-foot">
          <ul v-if="book.latest.tags.length" class="detail__tags" aria-label="知识点">
            <li v-for="tag in book.latest.tags" :key="tag.id">
              <span class="tag tag--point">{{ tag.name }}</span>
            </li>
          </ul>
          <StatusChip
            class="detail__status"
            :label="masteryStatusLabel(book.latest.mastery_status)"
            v-bind="statusChipSpec(book.latest.mastery_status)"
          />
        </div>
      </RouterLink>

      <div v-else class="detail__empty">
        <p>这本错题本还没有题目。</p>
        <button class="btn btn--outline btn--sm" type="button" @click="emit('create')">
          录入错题
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.detail__defs {
  position: absolute;
}

.detail {
  display: grid;
  grid-template-columns: 290px minmax(0, 1fr);
  gap: 28px;
  align-items: center;
  margin-bottom: var(--space-5);
  padding: 18px 24px 20px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface-subtle);
}

.detail__visual {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 260px;
  height: 300px;
  cursor: pointer;
  outline: none;
}

.detail__visual:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 4px;
}

.detail__visual canvas {
  display: block;
  width: 100%;
  height: 100%;
  filter: url(#qb-detail-ink);
}

.detail__body {
  min-width: 0;
}

.detail__top {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
}

.detail__eyebrow {
  margin: 0 0 4px;
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.detail__top h2 {
  margin: 0;
  font-size: 24px;
  line-height: 32px;
  font-weight: 650;
  letter-spacing: -0.01em;
}

.detail__count {
  color: var(--color-text-3);
  font-size: 13px;
  white-space: nowrap;
}

.detail__count b {
  margin-right: 3px;
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: 20px;
  font-weight: 650;
}

.detail__metrics {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 28px;
  margin-top: 16px;
}

.detail__metric {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: max-content;
}

.detail__metric b {
  font-family: var(--font-mono);
  font-size: 20px;
  line-height: 24px;
  font-weight: 650;
  letter-spacing: -0.02em;
}

.detail__metric small {
  color: var(--color-text-3);
  font-size: 12px;
  white-space: nowrap;
}

.detail__metric--last {
  margin-left: auto;
  align-items: flex-end;
  text-align: right;
}

.detail__metric--last b {
  color: var(--color-text-2);
  font-size: 14px;
  line-height: 24px;
  font-weight: 600;
}

.detail__mastery {
  margin-top: 16px;
}

.detail__bar {
  display: flex;
  height: 6px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--color-page-deep);
}

.detail__bar i {
  display: block;
  height: 100%;
  transition: width 0.3s ease;
}

.is-mastered {
  background: #1f9d63;
}

.is-reviewing {
  background: #d99a1e;
}

.is-unmastered {
  background: #d64545;
}

.detail__legend {
  display: flex;
  gap: 14px;
  margin-top: 8px;
  color: var(--color-text-3);
  font-size: 12px;
}

.detail__legend span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.detail__legend i {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 2px;
}

.detail__recent {
  display: block;
  margin-top: 16px;
  padding: 12px 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: inherit;
  transition: border-color 0.15s ease;
}

.detail__recent:hover {
  border-color: var(--color-border-strong);
}

.detail__recent:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.detail__recent-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  color: var(--color-text-3);
  font-size: 12px;
}

.detail__recent-head time {
  font-family: var(--font-mono);
}

.detail__stem {
  max-height: 48px;
  margin: 8px 0 10px;
  overflow: hidden;
  color: var(--color-text-1);
  font-size: 15px;
  line-height: 24px;
}

.detail__stem :deep(p) {
  margin: 0;
}

.detail__recent-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.detail__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.detail__status {
  flex: none;
}

.detail__empty {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 14px;
  padding: 12px;
  border: 1px dashed var(--color-border);
  color: var(--color-text-3);
  font-size: 13px;
}

.detail__empty p {
  margin: 0;
}

@media (max-width: 900px) {
  .detail {
    grid-template-columns: 190px minmax(0, 1fr);
    gap: 18px;
    padding: 16px 18px;
  }

  .detail__visual {
    width: 190px;
    height: 240px;
  }

  .detail__top h2 {
    font-size: 20px;
    line-height: 27px;
  }

  .detail__metrics {
    gap: 18px;
  }

  .detail__metric b {
    font-size: 18px;
  }
}

@media (max-width: 640px) {
  .detail {
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
    padding: 14px 16px;
  }

  .detail__visual {
    width: 170px;
    height: 210px;
    margin: 0 auto;
  }

  .detail__metric--last {
    margin-left: 0;
    align-items: flex-start;
    text-align: left;
  }
}
</style>
