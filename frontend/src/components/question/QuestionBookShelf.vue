<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { buildNotebook, type NotebookHandle } from '../../utils/notebook'
import type { ShelfBook } from '../../utils/questionBooks'

const props = defineProps<{
  books: ShelfBook[]
  selectedKey: string
  loading?: boolean
  view?: 'shelf' | 'list'
}>()
const emit = defineEmits<{
  select: [key: string]
  'update:view': [view: 'shelf' | 'list']
  search: []
}>()

const rowRef = ref<HTMLDivElement | null>(null)
const viewRef = ref<HTMLDivElement | null>(null)
const railRef = ref<HTMLDivElement | null>(null)
const thumbRef = ref<HTMLSpanElement | null>(null)
const frameRef = ref<HTMLDivElement | null>(null)
const hoveredKey = ref<string | null>(null)
const hoverCapable = window.matchMedia('(hover: hover)').matches
const tipRef = ref<HTMLDivElement | null>(null)
const tipPos = ref({ x: 0, y: 0 })

const hoveredBook = computed(
  () => props.books.find((book) => book.key === hoveredKey.value) ?? null,
)
const tipStyle = computed(() => ({
  left: `${tipPos.value.x}px`,
  top: `${tipPos.value.y}px`,
  '--tip-accent': hoveredBook.value?.accent ?? 'var(--color-primary)',
}))

function placeTip(clientX: number, clientY: number): void {
  const element = tipRef.value
  const width = element?.offsetWidth ?? 210
  const height = element?.offsetHeight ?? 96
  const gap = 16
  let left = clientX + gap
  if (left + width > window.innerWidth - 8) left = clientX - width - gap
  let top = clientY - height / 2
  top = Math.max(8, Math.min(window.innerHeight - height - 8, top))
  tipPos.value = { x: Math.max(8, left), y: top }
}

function moveBookTip(event: PointerEvent): void {
  if (hoveredKey.value) placeTip(event.clientX, event.clientY)
}

function focusBook(book: ShelfBook, event: FocusEvent): void {
  enterBook(book.key)
  const rect = (event.target as HTMLElement).getBoundingClientRect()
  placeTip(rect.left + rect.width / 2, rect.top + rect.height / 3)
}

interface BookInstance {
  key: string
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  group: THREE.Group
  notebook: NotebookHandle
  observer: ResizeObserver
  hoverAt: number
  seed: number
}

const instances = new Map<string, BookInstance>()
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
const clock = new THREE.Clock()
let raf = 0

function appearance(book: ShelfBook) {
  return {
    title: book.title,
    sub: book.sub,
    count: book.count,
    due: book.due,
    cover: book.cover,
    accent: book.accent,
    ribbon: book.ribbon,
  }
}

function createInstance(canvas: HTMLCanvasElement, book: ShelfBook): BookInstance {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'low-power',
  })
  renderer.setPixelRatio(Math.min(3, Math.max(2.5, window.devicePixelRatio || 1)))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.setClearAlpha(0)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100)
  camera.position.set(0.9, 0.9, 6.0)
  camera.lookAt(0, 0, 0)

  const group = new THREE.Group()
  group.rotation.y = -0.58
  group.scale.setScalar(1.1)
  scene.add(group)

  const notebook = buildNotebook(appearance(book), {
    anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
  })
  group.add(notebook.group)

  const resize = (): void => {
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (!width || !height) return
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()

  return {
    key: book.key,
    renderer,
    scene,
    camera,
    group,
    notebook,
    observer,
    hoverAt: 0,
    seed: Math.random() * 1000,
  }
}

function mountBooks(): void {
  const row = rowRef.value
  if (!row) return

  row.querySelectorAll<HTMLCanvasElement>('canvas[data-canvas]').forEach((canvas) => {
    const key = canvas.dataset.canvas
    if (!key || instances.has(key)) return
    const book = props.books.find((item) => item.key === key)
    if (!book) return
    const instance = createInstance(canvas, book)
    instances.set(key, instance)
    instance.renderer.render(instance.scene, instance.camera)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        canvas.closest('.book')?.setAttribute('data-live', 'true')
      })
    })
  })
}

function syncInstances(): void {
  const keys = new Set(props.books.map((book) => book.key))
  for (const [key, instance] of instances) {
    if (keys.has(key)) {
      const book = props.books.find((item) => item.key === key)
      if (book) instance.notebook.redraw(appearance(book))
      continue
    }
    instance.observer.disconnect()
    instance.notebook.dispose()
    instance.renderer.dispose()
    instances.delete(key)
  }
  mountBooks()
  updateFades()
}

function enterBook(key: string, event?: PointerEvent): void {
  hoveredKey.value = key
  if (event) void nextTick(() => placeTip(event.clientX, event.clientY))
  const instance = instances.get(key)
  if (instance) {
    instance.hoverAt = performance.now()
    instance.seed = Math.random() * 1000
  }
}

function leaveBook(key: string): void {
  if (hoveredKey.value === key) hoveredKey.value = null
}

function bookStyle(index: number): Record<string, string> {
  const activeIndex = props.books.findIndex((book) => book.key === hoveredKey.value)
  let shift = 0
  if (activeIndex >= 0 && index !== activeIndex) {
    const distance = index - activeIndex
    const gap = Math.abs(distance)
    if (gap <= 2) shift = Math.sign(distance) * (gap === 1 ? 34 : 16)
  }
  return {
    '--tier-y': `${[0, 16, 5][index % 3]}px`,
    '--shift': `${shift}px`,
    '--stack': String(props.books.length - index),
  }
}

function animate(): void {
  raf = requestAnimationFrame(animate)
  if (!instances.size) return
  const dt = Math.min(clock.getDelta(), 0.05)
  const t = performance.now()

  for (const instance of instances.values()) {
    const hovered = instance.key === hoveredKey.value
    const targetY = hovered ? -0.16 : -0.58
    const targetLift = hovered ? 0.1 : 0
    const targetScale = hovered ? 1.22 : 1.1
    const sinceHover = (t - instance.hoverAt) / 1000

    if (reduceMotion) {
      instance.group.rotation.y = targetY
      instance.group.rotation.z = 0
      instance.group.position.y = targetLift
      instance.group.scale.setScalar(targetScale)
      instance.renderer.render(instance.scene, instance.camera)
      continue
    }

    const wobble =
      !reduceMotion && hovered && sinceHover < 1.2
        ? Math.sin(sinceHover * 8 + instance.seed) * 0.045 * (1 - sinceHover / 1.2)
        : 0

    instance.group.rotation.y += (targetY - instance.group.rotation.y) * Math.min(1, dt * 7)
    instance.group.rotation.z += (wobble - instance.group.rotation.z) * Math.min(1, dt * 10)
    instance.group.position.y += (targetLift - instance.group.position.y) * Math.min(1, dt * 8)
    const scale = instance.group.scale.x + (targetScale - instance.group.scale.x) * Math.min(1, dt * 9)
    instance.group.scale.setScalar(scale)
    instance.renderer.render(instance.scene, instance.camera)
  }
}

/* ------------------------------------------------------------------ slider */

const RAIL_THUMB_RATIO = 0.15
let railStretch = 1
let stretchTarget = 1
let stretchRaf = 0
let stretchTimer = 0
let scrollTarget = 0
let scrollRaf = 0
let inertiaRaf = 0
let railDrag: {
  id: number
  startX: number
  startScroll: number
  onThumb: boolean
  offset: number
  history: { t: number; s: number }[]
} | null = null

function railBaseWidth(width: number): number {
  return Math.min(width, Math.max(20, width * RAIL_THUMB_RATIO))
}

function updateRail(): void {
  const row = rowRef.value
  const rail = railRef.value
  if (!row || !rail) return
  const max = row.scrollWidth - row.clientWidth
  const railW = rail.clientWidth
  if (!railW) return
  const baseW = railBaseWidth(railW)
  const thumbW = Math.min(railW, baseW * railStretch)
  const travel = Math.max(0, railW - baseW)
  const center = (max > 0 ? (row.scrollLeft / max) * travel : 0) + baseW / 2
  const x = Math.max(0, Math.min(railW - thumbW, center - thumbW / 2))
  rail.style.setProperty('--thumb-w', `${thumbW}px`)
  rail.style.setProperty('--thumb-x', `${x}px`)
  rail.setAttribute('aria-valuemax', String(Math.round(max)))
  rail.setAttribute('aria-valuenow', String(Math.round(row.scrollLeft)))
}

function updateFades(): void {
  const row = rowRef.value
  const view = viewRef.value
  if (!row || !view) return
  const max = row.scrollWidth - row.clientWidth
  const left = Math.min(72, Math.max(0, row.scrollLeft))
  const right = Math.min(72, Math.max(0, max - row.scrollLeft))
  view.style.setProperty('--fade-l', `${left}px`)
  view.style.setProperty('--fade-r', `${right}px`)
  updateRail()
}

function pumpStretch(): void {
  stretchRaf = 0
  const diff = stretchTarget - railStretch
  if (Math.abs(diff) < 0.004) {
    railStretch = stretchTarget
    updateRail()
    return
  }
  railStretch += diff * 0.2
  updateRail()
  stretchRaf = requestAnimationFrame(pumpStretch)
}

function setThumbStretch(next: number): void {
  stretchTarget = Math.max(1, next)
  if (!stretchRaf) stretchRaf = requestAnimationFrame(pumpStretch)
}

function settleScroll(): void {
  const row = rowRef.value
  if (!row) return
  scrollRaf = 0
  const max = row.scrollWidth - row.clientWidth
  scrollTarget = Math.min(max, Math.max(0, scrollTarget))
  const diff = scrollTarget - row.scrollLeft
  if (Math.abs(diff) < 0.4) {
    row.scrollLeft = scrollTarget
    updateFades()
    return
  }
  row.scrollLeft += diff * 0.12
  updateFades()
  scrollRaf = requestAnimationFrame(settleScroll)
}

function glideScroll(delta: number): void {
  stopInertia()
  const row = rowRef.value
  if (!row) return
  const max = row.scrollWidth - row.clientWidth
  if (max <= 0) return
  scrollTarget = Math.min(max, Math.max(0, scrollTarget + delta))
  if (!scrollRaf) scrollRaf = requestAnimationFrame(settleScroll)
}

function stopInertia(): void {
  const row = rowRef.value
  if (inertiaRaf) cancelAnimationFrame(inertiaRaf)
  inertiaRaf = 0
  if (row) row.style.transform = ''
}

function startInertia(velocity: number): void {
  stopInertia()
  const row = rowRef.value
  if (!row) return
  const limit = (): number => row.scrollWidth - row.clientWidth
  if (limit() <= 0) return
  let p = row.scrollLeft
  let v = Math.max(-1800, Math.min(1800, velocity))
  let last = performance.now()

  const frame = (now: number): void => {
    const dt = Math.min(0.032, Math.max(0.001, (now - last) / 1000))
    last = now
    const max = limit()
    if (p < 0) v += (-p * 900 - v * 42) * dt
    else if (p > max) v += ((max - p) * 900 - v * 42) * dt
    v *= Math.exp(-3.4 * dt)
    p += v * dt
    const clamped = Math.min(max, Math.max(0, p))
    row.scrollLeft = clamped
    scrollTarget = clamped
    const over = p - clamped
    row.style.transform = Math.abs(over) > 0.05 ? `translate3d(${-over}px, 0, 0)` : ''
    updateFades()
    if (Math.abs(v) < 6 && p >= 0 && p <= max) {
      row.style.transform = ''
      row.scrollLeft = clamped
      inertiaRaf = 0
      updateFades()
      return
    }
    inertiaRaf = requestAnimationFrame(frame)
  }
  inertiaRaf = requestAnimationFrame(frame)
}

function railMetrics(): { rect: DOMRect; thumbW: number; travel: number; max: number } {
  const rail = railRef.value
  const row = rowRef.value
  if (!rail || !row) return { rect: new DOMRect(), thumbW: 0, travel: 1, max: 0 }
  const rect = rail.getBoundingClientRect()
  const thumbW = railBaseWidth(rect.width)
  const max = row.scrollWidth - row.clientWidth
  return { rect, thumbW, travel: Math.max(1, rect.width - thumbW), max }
}

function onRailDown(event: PointerEvent): void {
  if (event.button !== 0) return
  event.preventDefault()
  const rail = railRef.value
  const thumb = thumbRef.value
  const row = rowRef.value
  if (!rail || !thumb || !row) return
  rail.focus()
  if (scrollRaf) {
    cancelAnimationFrame(scrollRaf)
    scrollRaf = 0
  }
  stopInertia()
  scrollTarget = row.scrollLeft

  const { rect, thumbW, travel, max } = railMetrics()
  if (max <= 0 || travel <= 0) return
  const thumbRect = thumb.getBoundingClientRect()
  const onThumb = event.clientX >= thumbRect.left && event.clientX <= thumbRect.right
  railDrag = {
    id: event.pointerId,
    startX: event.clientX,
    startScroll: row.scrollLeft,
    onThumb,
    offset: onThumb ? event.clientX - thumbRect.left : thumbW / 2,
    history: [{ t: performance.now(), s: row.scrollLeft }],
  }
  rail.setPointerCapture(event.pointerId)
  rail.dataset.drag = 'true'
  if (onThumb) return
  const x = Math.min(travel, Math.max(0, event.clientX - rect.left - railDrag.offset))
  scrollTarget = (x / travel) * max
  row.scrollLeft = scrollTarget
  railDrag.history = [{ t: performance.now(), s: scrollTarget }]
  updateFades()
}

function onRailMove(event: PointerEvent): void {
  const row = rowRef.value
  if (!railDrag || !row || event.pointerId !== railDrag.id) return
  const { rect, travel, max } = railMetrics()
  let next: number
  if (railDrag.onThumb) {
    next = railDrag.startScroll + ((event.clientX - railDrag.startX) / travel) * max
  } else {
    const x = Math.min(travel, Math.max(0, event.clientX - rect.left - railDrag.offset))
    next = (x / travel) * max
  }

  const now = performance.now()
  railDrag.history.push({ t: now, s: next })
  while (railDrag.history.length > 2 && now - railDrag.history[0].t > 120) {
    railDrag.history.shift()
  }
  const recent = railDrag.history
  if (recent.length >= 2) {
    const previous = recent[recent.length - 2]
    const latest = recent[recent.length - 1]
    const dt = latest.t - previous.t
    if (dt > 4) {
      const speed = Math.abs((latest.s - previous.s) / dt) * 1000
      setThumbStretch(1 + Math.min(1, speed / 1500))
      clearTimeout(stretchTimer)
      stretchTimer = window.setTimeout(() => setThumbStretch(1), 90)
    }
  }

  scrollTarget = Math.min(max, Math.max(0, next))
  row.scrollLeft = scrollTarget
  updateFades()
}

function onRailUp(event: PointerEvent): void {
  if (!railDrag || event.pointerId !== railDrag.id) return
  if (event.type === 'pointerup') {
    const now = performance.now()
    const recent = railDrag.history.filter((sample) => now - sample.t <= 100)
    if (recent.length >= 2) {
      const first = recent[0]
      const last = recent[recent.length - 1]
      const dt = last.t - first.t
      if (dt > 8) {
        const velocity = ((last.s - first.s) / dt) * 1000
        if (Math.abs(velocity) > 120) startInertia(velocity)
      }
    }
  }
  railDrag = null
  clearTimeout(stretchTimer)
  setThumbStretch(1)
  delete railRef.value?.dataset.drag
}

function onRailKey(event: KeyboardEvent): void {
  const row = rowRef.value
  if (!row) return
  const page = row.clientWidth * 0.85
  const keys: Record<string, number> = {
    ArrowLeft: -80,
    ArrowRight: 80,
    PageUp: -page,
    PageDown: page,
  }
  if (event.key in keys) glideScroll(keys[event.key] as number)
  else if (event.key === 'Home') glideScroll(-row.scrollLeft)
  else if (event.key === 'End') glideScroll(row.scrollWidth)
  else return
  event.preventDefault()
}

function onWheel(event: WheelEvent): void {
  const row = rowRef.value
  if (!row) return
  const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY)
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? row.clientWidth : 1
  const delta = (horizontal ? event.deltaX : event.deltaY) * unit
  if (!delta) return
  const max = row.scrollWidth - row.clientWidth
  if (max <= 0) return
  if (delta > 0 && scrollTarget >= max - 1) return
  if (delta < 0 && scrollTarget <= 1) return
  event.preventDefault()
  glideScroll(delta)
}

function onScroll(): void {
  const row = rowRef.value
  hoveredKey.value = null
  updateFades()
  if (row && !scrollRaf) scrollTarget = row.scrollLeft
}

function onResize(): void {
  updateFades()
}

function setupSlider(): void {
  const rail = railRef.value
  const row = rowRef.value
  const frame = frameRef.value
  if (!rail || !row || !frame) return
  row.addEventListener('scroll', onScroll, { passive: true })
  rail.addEventListener('pointerdown', onRailDown)
  rail.addEventListener('pointermove', onRailMove)
  rail.addEventListener('pointerup', onRailUp)
  rail.addEventListener('pointercancel', onRailUp)
  rail.addEventListener('lostpointercapture', onRailUp)
  rail.addEventListener('keydown', onRailKey)
  frame.addEventListener('wheel', onWheel, { passive: false })
  window.addEventListener('resize', onResize)
  scrollTarget = row.scrollLeft
  updateFades()
}

function teardownSlider(): void {
  const rail = railRef.value
  const row = rowRef.value
  const frame = frameRef.value
  row?.removeEventListener('scroll', onScroll)
  rail?.removeEventListener('pointerdown', onRailDown)
  rail?.removeEventListener('pointermove', onRailMove)
  rail?.removeEventListener('pointerup', onRailUp)
  rail?.removeEventListener('pointercancel', onRailUp)
  rail?.removeEventListener('lostpointercapture', onRailUp)
  rail?.removeEventListener('keydown', onRailKey)
  frame?.removeEventListener('wheel', onWheel)
  window.removeEventListener('resize', onResize)
}

function replayIntro(): void {
  const row = rowRef.value
  const view = viewRef.value
  if (!row || !view) return
  view.classList.add('is-resetting')
  row.querySelectorAll<HTMLElement>('.book').forEach((el) => el.removeAttribute('data-live'))
  void row.offsetWidth
  view.classList.remove('is-resetting')
  requestAnimationFrame(() => {
    updateFades()
    requestAnimationFrame(() => {
      row.querySelectorAll<HTMLElement>('.book').forEach((el) => {
        if (el.querySelector('canvas[data-canvas]')) el.setAttribute('data-live', 'true')
      })
    })
  })
}

onMounted(() => {
  void nextTick(() => {
    mountBooks()
    setupSlider()
    clock.start()
    animate()
  })
})

watch(
  () => props.books,
  () => {
    void nextTick(syncInstances)
  },
  { deep: true },
)

watch(
  () => props.view,
  (next, previous) => {
    if (next === 'shelf' && previous === 'list') void nextTick(replayIntro)
  },
)

onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  if (scrollRaf) cancelAnimationFrame(scrollRaf)
  if (inertiaRaf) cancelAnimationFrame(inertiaRaf)
  if (stretchRaf) cancelAnimationFrame(stretchRaf)
  clearTimeout(stretchTimer)
  teardownSlider()
  for (const instance of instances.values()) {
    instance.observer.disconnect()
    instance.notebook.dispose()
    instance.renderer.dispose()
    instance.renderer.forceContextLoss()
  }
  instances.clear()
})
</script>

<template>
  <section class="shelf" aria-labelledby="question-shelf-title">
    <div class="shelf__head">
      <span class="shelf__no" aria-hidden="true">01</span>
      <h2 id="question-shelf-title">选择错题本</h2>
      <div class="shelf__tools">
        <button class="icon-btn" type="button" aria-label="搜索错题" @click="emit('search')">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.9"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="6.5" />
            <path d="m16 16 4 4" />
          </svg>
        </button>
        <div class="seg" role="group" aria-label="错题本视图">
          <button
            type="button"
            class="seg__btn"
            :class="{ 'is-active': (view ?? 'shelf') === 'shelf' }"
            :aria-pressed="(view ?? 'shelf') === 'shelf'"
            aria-label="书脊视图"
            @click="emit('update:view', 'shelf')"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M5 4h5v16H5zM14 4h5v16h-5z" />
            </svg>
          </button>
          <button
            type="button"
            class="seg__btn"
            :class="{ 'is-active': view === 'list' }"
            :aria-pressed="view === 'list'"
            aria-label="列表视图"
            @click="emit('update:view', 'list')"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
        </div>
      </div>
    </div>

    <svg class="shelf__defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <filter
          id="qb-ink"
          x="-10%"
          y="-10%"
          width="120%"
          height="120%"
          color-interpolation-filters="sRGB"
        >
          <feComponentTransfer in="SourceAlpha" result="hard">
            <feFuncA type="linear" slope="12" intercept="-5.5" />
          </feComponentTransfer>
          <feMorphology in="hard" operator="dilate" radius="3.2" result="shape" />
          <feFlood flood-color="#2b333f" flood-opacity="0.96" result="ink" />
          <feComposite in="ink" in2="shape" operator="in" result="line" />
          <feGaussianBlur in="line" stdDeviation="0.35" result="soft" />
          <feMerge>
            <feMergeNode in="soft" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <filter
          id="qb-ink-active"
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

    <div v-show="(view ?? 'shelf') === 'shelf'" ref="frameRef" class="shelf__window">
      <div
        ref="railRef"
        class="shelf__rail"
        role="scrollbar"
        aria-label="左右拖动浏览错题本"
        aria-orientation="horizontal"
        aria-controls="question-shelf-row"
        aria-valuemin="0"
        aria-valuemax="0"
        aria-valuenow="0"
        tabindex="0"
      >
        <span ref="thumbRef" class="shelf__thumb"></span>
      </div>

      <div ref="viewRef" class="shelf__viewport">
        <div
          id="question-shelf-row"
          ref="rowRef"
          class="shelf__row"
          role="group"
          aria-label="错题本"
        >
          <button
            v-for="(book, index) in books"
            :key="book.key"
            type="button"
            class="book"
            :class="{ 'is-active': book.key === selectedKey }"
            :aria-pressed="book.key === selectedKey"
            :style="bookStyle(index)"
            @click="emit('select', book.key)"
            @pointerenter="enterBook(book.key, $event)"
            @pointermove="moveBookTip"
            @pointerleave="leaveBook(book.key)"
            @focus="focusBook(book, $event)"
            @blur="leaveBook(book.key)"
          >
            <span class="book__stage">
              <canvas :data-canvas="book.key" aria-hidden="true"></canvas>
            </span>
            <span class="book__meta">
              <span class="book__name">
                <span class="book__title">{{ book.title }}</span>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="m9 6 6 6-6 6" />
                </svg>
              </span>
              <span v-if="!loading" class="book__stat">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="8.5" />
                  <path d="M12 7.5V12l3 2" />
                </svg>
                {{ book.count }} 道 · {{ book.last }}
              </span>
              <span v-else class="book__stat book__stat--skeleton" aria-hidden="true"></span>
            </span>
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="hoveredBook && hoverCapable && !loading"
      ref="tipRef"
      class="book-tip"
      :style="tipStyle"
      aria-hidden="true"
    >
      <div class="book-tip__head">
        <strong>{{ hoveredBook.title }}</strong>
        <span>{{ hoveredBook.count }} 道</span>
      </div>
      <div class="book-tip__stats">
        <span>待复习 <b>{{ hoveredBook.due }}</b></span>
        <span>掌握率 <b>{{ hoveredBook.rate }}%</b></span>
        <span>已掌握 <b>{{ hoveredBook.mastered }}</b></span>
      </div>
      <span class="book-tip__last">最近录入 · {{ hoveredBook.last }}</span>
    </div>

    <div v-if="view === 'list'" class="shelf__list" role="group" aria-label="错题本列表">
      <button
        v-for="book in books"
        :key="book.key"
        type="button"
        class="srow"
        :class="{ 'is-active': book.key === selectedKey }"
        :aria-pressed="book.key === selectedKey"
        :style="{ '--row-accent': book.accent }"
        @click="emit('select', book.key)"
      >
        <span class="srow__name">
          <span class="srow__swatch" aria-hidden="true"></span>
          {{ book.title }}
        </span>
        <span class="srow__meta">{{ loading ? '—' : `${book.count} 道` }}</span>
        <span class="srow__meta">{{ loading ? '—' : `待复习 ${book.due}` }}</span>
        <span class="srow__bar" aria-hidden="true">
          <i :style="{ width: loading ? '0%' : `${book.rate}%` }"></i>
        </span>
        <span class="srow__rate">{{ loading ? '—' : `${book.rate}%` }}</span>
        <svg
          class="srow__go"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="m9 6 6 6-6 6" />
        </svg>
      </button>
    </div>
  </section>
</template>

<style scoped>
.shelf {
  --book-w: 152px;
  --book-step: 114px;
  --shelf-pad-x: 72px;
  --meta-lift: -141px;
  margin-top: 26px;
  padding-top: 18px;
  border-top: 1px solid var(--color-border);
  margin-bottom: var(--space-5);
}

.shelf__head {
  position: relative;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 0 0 4px 12px;
}

.shelf__head::before {
  content: '';
  position: absolute;
  left: 0;
  top: 50%;
  width: 3px;
  height: 26px;
  border-radius: 2px;
  background: var(--color-primary);
  transform: translateY(-50%);
}

.shelf__no {
  color: var(--color-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.shelf__head h2 {
  margin: 0;
  font-size: 22px;
  line-height: 30px;
  font-weight: 650;
  letter-spacing: -0.01em;
}

@keyframes sk-shimmer {
  0% {
    background-position: 100% 50%;
  }
  100% {
    background-position: 0 50%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .book__stat--skeleton {
    animation: none;
  }
}

.shelf__tools {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border: 1px solid var(--color-border);
  border-radius: 4px;
  background: var(--color-surface);
  color: var(--color-text-2);
  cursor: pointer;
}

.icon-btn:hover {
  border-color: var(--color-primary-border);
  color: var(--color-primary);
}

.icon-btn svg {
  width: 14px;
  height: 14px;
}

.seg {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--color-border);
  border-radius: 4px;
  background: var(--color-surface);
}

.seg__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 24px;
  border: 0;
  border-radius: 2px;
  background: transparent;
  color: var(--color-text-4);
  cursor: pointer;
}

.seg__btn:hover {
  color: var(--color-text-1);
}

.seg__btn.is-active {
  background: var(--color-fill-2, #f2f3f5);
  color: var(--color-text-1);
}

.seg__btn svg {
  width: 14px;
  height: 14px;
}

.shelf__list {
  margin-top: 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  overflow: hidden;
}

.srow {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) 72px 88px 120px 56px 28px;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 12px 16px;
  border: 0;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text-2);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.srow:last-child {
  border-bottom: 0;
}

.srow:hover {
  background: var(--color-fill-1, #fafafa);
}

.srow.is-active {
  background: var(--color-primary-softer);
}

.srow__name {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  color: var(--color-text-1);
  font-size: 14px;
  font-weight: 600;
}

.srow__swatch {
  width: 8px;
  height: 22px;
  flex: none;
  border-radius: 1px;
  background: var(--row-accent, var(--color-primary));
}

.srow__meta {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 12px;
}

.srow__bar {
  height: 6px;
  overflow: hidden;
  border-radius: 3px;
  background: var(--color-fill-2, #f2f3f5);
}

.srow__bar i {
  display: block;
  height: 100%;
  border-radius: 3px;
  background: var(--row-accent, var(--color-primary));
  transition: width 0.3s ease;
}

.srow__rate {
  color: var(--color-text-2);
  font-family: var(--font-mono);
  font-size: 12px;
  text-align: right;
}

.srow__go {
  width: 14px;
  height: 14px;
  color: var(--color-text-4);
}

.srow:hover .srow__go {
  color: var(--color-primary);
}

@media (max-width: 767px) {
  .shelf__head {
    flex-wrap: wrap;
    gap: 10px;
  }

  .srow {
    grid-template-columns: minmax(0, 1fr) 52px 34px 20px;
    gap: 10px;
    padding: 11px 12px;
  }

  .srow__meta:nth-child(3),
  .srow__bar {
    display: none;
  }
}

.shelf__defs {
  position: absolute;
}

.book-tip {
  position: fixed;
  z-index: 90;
  min-width: 200px;
  padding: 10px 12px 11px;
  border: 1px solid var(--color-border);
  border-left: 3px solid var(--tip-accent, var(--color-primary));
  background: var(--color-surface);
  box-shadow: 0 10px 28px rgba(20, 28, 45, 0.14);
  color: var(--color-text-1);
  pointer-events: none;
}

.book-tip__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
}

.book-tip__head strong {
  font-size: 13px;
  font-weight: 650;
}

.book-tip__head span {
  color: var(--color-text-3);
  font-family: var(--font-mono);
  font-size: 12px;
}

.book-tip__stats {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  margin-top: 8px;
  color: var(--color-text-3);
  font-size: 12px;
}

.book-tip__stats b {
  margin-left: 2px;
  color: var(--color-text-1);
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 650;
}

.book-tip__last {
  display: block;
  margin-top: 6px;
  color: var(--color-text-3);
  font-size: 12px;
}

.shelf__window {
  width: 100%;
  max-width: calc(var(--shelf-pad-x) * 2 + var(--book-step) * 5 + var(--book-w));
  margin: 8px auto 0;
}

.shelf__rail {
  --thumb-w: 15%;
  --thumb-x: 0px;
  position: relative;
  display: flex;
  align-items: center;
  width: 30%;
  height: 18px;
  margin: 0 auto 8px;
  cursor: grab;
  touch-action: none;
  outline: none;
  user-select: none;
  -webkit-user-select: none;
}

.shelf__rail[hidden] {
  display: none;
}

.shelf__rail::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  height: 2px;
  border-radius: 1px;
  background: var(--color-border);
}

.shelf__thumb {
  position: absolute;
  top: 50%;
  left: 0;
  width: var(--thumb-w);
  height: 6px;
  border-radius: 3px;
  background: var(--color-primary);
  transform: translate(var(--thumb-x), -50%);
  transition:
    height 0.15s ease,
    background-color 0.15s ease;
}

.shelf__rail:hover .shelf__thumb,
.shelf__rail:focus-visible .shelf__thumb,
.shelf__rail[data-drag='true'] .shelf__thumb {
  height: 8px;
  background: var(--color-primary-hover);
}

.shelf__rail[data-drag='true'] {
  cursor: grabbing;
}

.shelf__viewport {
  --fade-l: 0px;
  --fade-r: 0px;
  position: relative;
  width: 100%;
  overflow: hidden;
  -webkit-mask-image: linear-gradient(
    to right,
    transparent 0,
    #000 var(--fade-l),
    #000 calc(100% - var(--fade-r)),
    transparent 100%
  );
  mask-image: linear-gradient(
    to right,
    transparent 0,
    #000 var(--fade-l),
    #000 calc(100% - var(--fade-r)),
    transparent 100%
  );
}

.shelf__row {
  display: flex;
  align-items: flex-start;
  justify-content: safe center;
  padding: 32px var(--shelf-pad-x) 40px;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  overscroll-behavior-x: contain;
  user-select: none;
  -webkit-user-select: none;
}

.shelf__row::-webkit-scrollbar {
  display: none;
}

.shelf__viewport.is-resetting .book__meta {
  transition: none;
}

.shelf__viewport.is-resetting .book__stage {
  animation: none;
  opacity: 0;
}

.book {
  position: relative;
  display: flex;
  flex: 0 0 var(--book-w);
  flex-direction: column;
  align-items: center;
  width: var(--book-w);
  margin-top: var(--tier-y, 0px);
  margin-left: calc(var(--book-step) - var(--book-w));
  padding: 0 0 14px;
  border: 0;
  background: none;
  font: inherit;
  color: inherit;
  cursor: pointer;
  outline: none;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
  z-index: var(--stack, 1);
  transform: translateX(var(--shift, 0));
  will-change: transform;
  transition:
    transform 0.45s cubic-bezier(0.34, 1.56, 0.64, 1),
    margin-top 0.3s ease;
}

.book:hover,
.book:focus-visible {
  z-index: 60;
}

.book__stage {
  position: relative;
  width: 100%;
  aspect-ratio: 132 / 182;
  opacity: 0;
  transform-origin: 50% 100%;
  will-change: transform;
  transition:
    transform 0.5s cubic-bezier(0.34, 1.56, 0.64, 1),
    filter 0.4s ease;
}

.book[data-live='true'] .book__stage {
  opacity: 1;
  animation: book-pop 0.55s cubic-bezier(0.34, 1.56, 0.64, 1) 0.55s backwards;
}

@keyframes book-pop {
  from {
    opacity: 0;
    transform: translateY(18px) scale(0.94);
  }
}

.book__meta {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 100%;
  transform: translateY(var(--meta-lift));
  transition: transform 0.55s cubic-bezier(0.2, 0.8, 0.2, 1);
}

.book[data-live='true'] .book__meta {
  transform: translateY(0);
}

@media (prefers-reduced-motion: reduce) {
  .book__meta {
    transition: none;
  }
  .book[data-live='true'] .book__stage {
    animation: none;
  }
}

.book__stage::before {
  content: '';
  position: absolute;
  inset: 10px 18px;
  border-radius: 3px 6px 6px 3px;
  background: linear-gradient(100deg, #f2f4f7 0%, #f8f9fb 38%, #eef1f5 60%, #f2f4f7 100%);
  background-size: 200% 100%;
  border: 1px solid var(--color-border);
  transition: opacity 0.32s ease;
  animation: book-loading 1.5s ease-in-out infinite;
}

@keyframes book-loading {
  0% {
    background-position: 100% 0;
  }
  100% {
    background-position: -100% 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .book__stage::before {
    animation: none;
  }
}

.book[data-live='true'] .book__stage::before {
  opacity: 0;
  animation: none;
}

.book:focus-visible .book__stage {
  outline: 2px solid var(--color-primary);
  outline-offset: 4px;
  border-radius: 8px;
}

.book:hover .book__stage,
.book:focus-visible .book__stage {
  transform: translateY(-20px);
}

.book__stage canvas {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.36s ease;
  filter: url(#qb-ink);
}

.book[data-live='true'] .book__stage canvas {
  opacity: 1;
}

.book.is-active .book__stage canvas {
  filter: url(#qb-ink-active);
}

.book__name {
  display: flex;
  align-items: center;
  gap: 3px;
  width: var(--book-step);
  margin-top: 14px;
  margin-left: calc(var(--book-w) - var(--book-step));
  overflow: hidden;
  color: var(--color-text-2);
  font-size: var(--text-sm);
  font-weight: 600;
  line-height: 22px;
  white-space: nowrap;
}

.book__title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}


.book__name svg {
  width: 13px;
  height: 13px;
  flex: none;
  color: var(--color-primary);
  opacity: 0;
  transition: opacity 0.2s ease;
}

.book:hover .book__name svg,
.book:focus-visible .book__name svg,
.book.is-active .book__name svg {
  opacity: 1;
}

.book.is-active .book__name {
  color: var(--color-text-1);
}

.book.is-active .book__name::after {
  content: '';
  width: 4px;
  height: 4px;
  flex: none;
  border-radius: 50%;
  background: var(--color-text-2);
  box-shadow: 0 0 0 3px rgba(75, 85, 99, 0.16);
}

.book__stat {
  display: flex;
  align-items: center;
  gap: 3px;
  width: var(--book-step);
  margin-top: 4px;
  margin-left: calc(var(--book-w) - var(--book-step));
  overflow: hidden;
  color: var(--color-text-3);
  font-size: 11.5px;
  line-height: 17px;
  white-space: nowrap;
}

.book__stat--skeleton {
  display: block;
  height: 10px;
  margin-top: 6px;
  border-radius: 2px;
  background: linear-gradient(90deg, #f2f3f5 25%, #e7eaee 37%, #f2f3f5 63%);
  background-size: 400% 100%;
  animation: sk-shimmer 1.3s ease infinite;
}

.book__stat svg {
  width: 11px;
  height: 11px;
  flex: none;
}

@media (max-width: 767px) {
  .shelf {
    --book-w: 132px;
    --book-step: 100px;
    --shelf-pad-x: 24px;
    --meta-lift: -127px;
  }
}
</style>
