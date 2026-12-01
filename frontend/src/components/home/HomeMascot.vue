<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type * as ThreeNamespace from 'three'
import Mascot3D from '../common/Mascot3D.vue'

const props = withDefaults(defineProps<{ outlineScale?: number }>(), { outlineScale: 1.08 })

let THREE: typeof ThreeNamespace
const canvasRef = ref<HTMLCanvasElement | null>(null)
const fallback = ref(false)
let disposeScene: (() => void) | null = null

const COLORS = {
  paper: '#f7f8fa',
  ink: '#1b1f24',
  blue: '#165dff',
  blush: '#e1eeff',
  grey: '#cfd3da',
  line: '#cfd7e0',
} as const

const CARD_WIDTH = 2.1
const CARD_HEIGHT = 2.5
const CARD_DEPTH = 0.24
const CARD_BASE_Y = 0.5
const FRONT_Z = CARD_DEPTH / 2 + 0.026
const EYE_Y = 0.51
const EYE_OFFSET_X = 0.35
const TEXTURE_WIDTH = 1024
const TEXTURE_HEIGHT = 1219
const SCALE_X = TEXTURE_WIDTH / 210
const SCALE_Y = TEXTURE_HEIGHT / 250

const fx = (x: number): number => (x - 95) * SCALE_X
const fy = (y: number): number => (y - 80) * SCALE_Y

function flatDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
): void {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(fx(x), fy(y), radius * SCALE_X, 0, Math.PI * 2)
  ctx.fill()
}

function drawBase(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = COLORS.paper
  ctx.fillRect(0, 0, TEXTURE_WIDTH, TEXTURE_HEIGHT)

  ctx.beginPath()
  ctx.moveTo(fx(251), fy(80))
  ctx.lineTo(fx(305), fy(134))
  ctx.lineTo(fx(251), fy(134))
  ctx.closePath()
  ctx.fillStyle = COLORS.blue
  ctx.fill()

  for (const y of [293, 307]) {
    ctx.strokeStyle = COLORS.line
    ctx.lineWidth = 2.4 * SCALE_X
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(fx(130), fy(y))
    ctx.lineTo(fx(270), fy(y))
    ctx.stroke()
  }

  flatDot(ctx, 180, 250, 6, COLORS.grey)
  flatDot(ctx, 200, 250, 6, COLORS.grey)
  flatDot(ctx, 220, 250, 6, COLORS.blue)
}

function drawCheeks(ctx: CanvasRenderingContext2D): void {
  for (const cx of [144, 256]) {
    ctx.fillStyle = COLORS.blush
    ctx.beginPath()
    ctx.ellipse(fx(cx), fy(190), 20 * SCALE_X, 10 * SCALE_Y, 0, 0, Math.PI * 2)
    ctx.fill()
  }
}

function drawSmile(ctx: CanvasRenderingContext2D): void {
  ctx.strokeStyle = COLORS.ink
  ctx.lineWidth = 6.5 * SCALE_X
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(fx(178), fy(194))
  ctx.quadraticCurveTo(fx(200), fy(214), fx(222), fy(194))
  ctx.stroke()
}

function drawFace(ctx: CanvasRenderingContext2D): void {
  drawCheeks(ctx)
  drawSmile(ctx)
}

function createFrontTexture(renderer: ThreeNamespace.WebGLRenderer): ThreeNamespace.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = TEXTURE_WIDTH
  canvas.height = TEXTURE_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建 2D 画布')

  drawBase(ctx)
  drawFace(ctx)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  texture.needsUpdate = true
  return texture
}

function createCardShape(): ThreeNamespace.Shape {
  const shape = new THREE.Shape()
  shape.moveTo(0.24, 0)
  shape.lineTo(1.86, 0)
  shape.quadraticCurveTo(2.1, 0, 2.1, 0.24)
  shape.lineTo(2.1, 1.96)
  shape.lineTo(1.56, 2.5)
  shape.lineTo(0.24, 2.5)
  shape.quadraticCurveTo(0, 2.5, 0, 2.26)
  shape.lineTo(0, 0.24)
  shape.quadraticCurveTo(0, 0, 0.24, 0)
  shape.closePath()
  return shape
}

function makeFrontOverlay(
  shape: ThreeNamespace.Shape,
  z: number,
  material: ThreeNamespace.MeshBasicMaterial,
): ThreeNamespace.Mesh {
  const geometry = new THREE.ShapeGeometry(shape, 24)
  geometry.translate(-CARD_WIDTH / 2, -CARD_HEIGHT / 2, 0)
  const position = geometry.attributes.position
  const uv = geometry.attributes.uv
  for (let index = 0; index < uv.count; index += 1) {
    uv.setXY(
      index,
      (position.getX(index) + CARD_WIDTH / 2) / CARD_WIDTH,
      (position.getY(index) + CARD_HEIGHT / 2) / CARD_HEIGHT,
    )
  }
  uv.needsUpdate = true

  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.z = z
  return mesh
}

function createEyeGeometry(): ThreeNamespace.ShapeGeometry {
  const width = 0.2
  const height = 0.36
  const radius = width / 2
  const x = -width / 2
  const y = -height / 2
  const shape = new THREE.Shape()

  shape.moveTo(x + radius, y)
  shape.lineTo(x + width - radius, y)
  shape.quadraticCurveTo(x + width, y, x + width, y + radius)
  shape.lineTo(x + width, y + height - radius)
  shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height)
  shape.lineTo(x + radius, y + height)
  shape.quadraticCurveTo(x, y + height, x, y + height - radius)
  shape.lineTo(x, y + radius)
  shape.quadraticCurveTo(x, y, x + radius, y)
  shape.closePath()

  return new THREE.ShapeGeometry(shape, 12)
}

function createScene(canvas: HTMLCanvasElement): () => void {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.setClearAlpha(0)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100)
  camera.position.set(2.6, 1.35, 7.35)
  camera.lookAt(0, -0.02, 0)

  const card = new THREE.Group()
  card.position.y = CARD_BASE_Y
  scene.add(card)

  const shape = createCardShape()
  const bodyGeometry = new THREE.ExtrudeGeometry(shape, {
    depth: CARD_DEPTH,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.018,
    bevelSegments: 2,
    curveSegments: 24,
  })
  bodyGeometry.translate(-CARD_WIDTH / 2, -CARD_HEIGHT / 2, -CARD_DEPTH / 2)

  const blueMaterial = new THREE.MeshBasicMaterial({ color: COLORS.blue })
  const inkMaterial = new THREE.MeshBasicMaterial({
    color: COLORS.ink,
    side: THREE.BackSide,
  })

  const body = new THREE.Mesh(bodyGeometry, [blueMaterial, blueMaterial])
  card.add(body)

  const outline = new THREE.Mesh(bodyGeometry.clone(), inkMaterial)
  outline.scale.setScalar(props.outlineScale)
  card.add(outline)

  const frontTexture = createFrontTexture(renderer)
  const frontMaterial = new THREE.MeshBasicMaterial({
    map: frontTexture,
    side: THREE.DoubleSide,
  })
  frontMaterial.toneMapped = false
  const front = makeFrontOverlay(shape, FRONT_Z, frontMaterial)
  card.add(front)

  const eyeGeometry = createEyeGeometry()
  const eyeMaterial = new THREE.MeshBasicMaterial({ color: COLORS.ink })
  const eyes = new THREE.Group()
  eyes.position.set(0, EYE_Y, FRONT_Z + 0.002)
  const leftEye = new THREE.Mesh(eyeGeometry, eyeMaterial)
  leftEye.position.x = -EYE_OFFSET_X
  const rightEye = new THREE.Mesh(eyeGeometry, eyeMaterial)
  rightEye.position.x = EYE_OFFSET_X
  eyes.add(leftEye, rightEye)
  card.add(eyes)

  const backDotGeometry = new THREE.CircleGeometry(0.035, 16)
  const backDotMaterial = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    side: THREE.DoubleSide,
  })
  for (const ix of [-1, 0, 1]) {
    for (const iy of [-1, 0, 1]) {
      const dot = new THREE.Mesh(backDotGeometry, backDotMaterial)
      dot.position.set(ix * 0.12, iy * 0.12, -CARD_DEPTH / 2 - 0.026)
      card.add(dot)
    }
  }

  const clock = new THREE.Clock()
  let frame = 0
  let intro = 0
  let pointerX = 0
  let pointerY = 0
  let targetPointerX = 0
  let targetPointerY = 0
  let dragging = false
  let dragPointerId: number | null = null
  let dragStartX = 0
  let dragStartCardX = 0

  const DRAG_RANGE = 0.45
  const DRAG_WORLD_PER_PX = 0.02
  const clamp = (value: number, min: number, max: number): number =>
    Math.min(max, Math.max(min, value))

  const resize = (): void => {
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (width === 0 || height === 0) return
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }

  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()

  const updateFacing = (event: PointerEvent): void => {
    const rect = canvas.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    const centerX = rect.left + rect.width / 2
    const centerY = rect.top + rect.height * 0.34
    targetPointerX = clamp((event.clientX - centerX) / 420, -1, 1)
    targetPointerY = clamp((event.clientY - centerY) / 420, -1, 1)
  }

  const onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    dragging = true
    dragPointerId = event.pointerId
    dragStartX = event.clientX
    dragStartCardX = card.position.x
    canvas.style.cursor = 'grabbing'
    event.preventDefault()
  }

  const onPointerMove = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' || event.pointerType === 'pen') {
      updateFacing(event)
    }
    if (!dragging || event.pointerId !== dragPointerId) return
    const offset = (event.clientX - dragStartX) * DRAG_WORLD_PER_PX
    card.position.x = clamp(dragStartCardX + offset, -DRAG_RANGE, DRAG_RANGE)
  }

  const onPointerUp = (event: PointerEvent): void => {
    if (!dragging || event.pointerId !== dragPointerId) return
    dragging = false
    dragPointerId = null
    canvas.style.cursor = ''
  }

  const resetFacing = (): void => {
    targetPointerX = 0
    targetPointerY = 0
  }

  canvas.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
  window.addEventListener('blur', resetFacing)

  let active = true
  const animate = (): void => {
    if (!active) return
    frame = requestAnimationFrame(animate)
    const dt = Math.min(clock.getDelta(), 0.05)
    const t = performance.now()

    intro = Math.min(1, intro + dt * 2.2)
    pointerX += (targetPointerX - pointerX) * Math.min(1, dt * 6)
    pointerY += (targetPointerY - pointerY) * Math.min(1, dt * 6)
    const eased = 1 - Math.pow(1 - intro, 3)

    card.scale.setScalar(0.94 + 0.06 * eased)
    card.rotation.y = Math.sin(t * 0.00055) * 0.12 + pointerX * 0.22
    card.rotation.x = Math.sin(t * 0.00042) * 0.018 + pointerY * 0.08
    card.position.y = CARD_BASE_Y + Math.sin(t * 0.0009) * 0.025

    if (!dragging) {
      card.position.x *= Math.max(0, 1 - dt * 9)
      if (Math.abs(card.position.x) < 0.001) card.position.x = 0
    }
    card.rotation.z = -card.position.x * 0.12

    eyes.position.x = pointerX * 0.055
    eyes.position.y = EYE_Y - pointerY * 0.035

    renderer.render(scene, camera)
  }

  const start = (): void => {
    if (active) return
    active = true
    clock.start()
    animate()
  }
  const stop = (): void => {
    if (!active) return
    active = false
    cancelAnimationFrame(frame)
  }
  const onVisibilityChange = (): void => {
    if (document.hidden) stop()
    else start()
  }
  const intersection = new IntersectionObserver(
    (entries) => {
      if (entries[0]?.isIntersecting) start()
      else stop()
    },
    { threshold: 0.01 },
  )
  intersection.observe(canvas)
  document.addEventListener('visibilitychange', onVisibilityChange)
  animate()
  if (document.hidden) stop()

  return () => {
    stop()
    observer.disconnect()
    intersection.disconnect()
    document.removeEventListener('visibilitychange', onVisibilityChange)
    canvas.removeEventListener('pointerdown', onPointerDown)
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerUp)
    window.removeEventListener('blur', resetFacing)
    frontTexture.dispose()
    frontMaterial.dispose()
    front.geometry.dispose()
    eyeGeometry.dispose()
    eyeMaterial.dispose()
    bodyGeometry.dispose()
    outline.geometry.dispose()
    blueMaterial.dispose()
    inkMaterial.dispose()
    backDotGeometry.dispose()
    backDotMaterial.dispose()
    renderer.dispose()
  }
}

onMounted(async () => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    fallback.value = true
    return
  }
  const canvas = canvasRef.value
  if (!canvas) {
    fallback.value = true
    return
  }
  try {
    THREE = await import('three')
    disposeScene = createScene(canvas)
  } catch {
    fallback.value = true
  }
})

onBeforeUnmount(() => {
  disposeScene?.()
  disposeScene = null
})
</script>

<template>
  <div v-if="fallback" class="home-mascot__fallback">
    <Mascot3D :size="180" state="curious" />
  </div>
  <canvas v-else ref="canvasRef" class="home-mascot__canvas" aria-hidden="true" />
</template>

<style scoped>
.home-mascot__canvas {
  display: block;
  width: 100%;
  height: 220px;
  cursor: grab;
  touch-action: none;
}

.home-mascot__fallback {
  display: grid;
  height: 220px;
  place-items: center;
}
</style>
