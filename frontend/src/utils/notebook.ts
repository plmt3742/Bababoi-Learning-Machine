/**
 * 错题本 3D 模型：纯色平涂、无光照，体积只有前后封面、内页块和书脊。
 * 描边不画在模型上，由页面按渲染后的轮廓统一处理（SVG feMorphology 滤镜）。
 */
import * as THREE from 'three'

export interface NotebookAppearance {
  title: string
  sub: string
  count: number | string
  due: number
  cover: string
  accent: string
  ribbon: string
}

export interface NotebookHandle {
  group: THREE.Group
  redraw: (next: NotebookAppearance) => void
  setOpen: (value: number) => void
  dispose: () => void
}

export const NOTEBOOK = {
  W: 1.66,
  H: 2.24,
  R: 0.07,
  COVER_T: 0.03,
  PAGES_T: 0.26,
  INSET: 0.05,
} as const

export const TOTAL_T = NOTEBOOK.PAGES_T + NOTEBOOK.COVER_T * 2

function roundedRect(w: number, h: number, r: number): THREE.Shape {
  const shape = new THREE.Shape()
  shape.moveTo(0, 0)
  shape.lineTo(w - r, 0)
  shape.quadraticCurveTo(w, 0, w, r)
  shape.lineTo(w, h - r)
  shape.quadraticCurveTo(w, h, w - r, h)
  shape.lineTo(0, h)
  shape.lineTo(0, 0)
  return shape
}

function makeEdgeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 512
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建 2D 画布')

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, 64, 512)
  ctx.strokeStyle = '#e8ecf1'
  ctx.lineWidth = 2
  for (let y = 5; y < 512; y += 9) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(64, y)
    ctx.stroke()
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export function makeLabelCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 1376
  return canvas
}

export function drawLabel(canvas: HTMLCanvasElement, book: NotebookAppearance): void {
  const scale = 2
  const cw = canvas.width / scale
  const ch = canvas.height / scale
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建封面画布')

  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  const pad = 46

  ctx.clearRect(0, 0, cw, ch)
  ctx.fillStyle = book.cover
  ctx.fillRect(0, 0, cw, ch)

  ctx.fillStyle = book.accent
  ctx.fillRect(0, 0, 9, ch)

  ctx.fillStyle = book.accent
  ctx.font = '600 19px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText('错题本', pad + 8, 62)

  ctx.strokeStyle = book.accent
  ctx.globalAlpha = 0.28
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(pad + 8, 88)
  ctx.lineTo(cw - pad, 88)
  ctx.stroke()
  ctx.globalAlpha = 1

  ctx.fillStyle = '#1b1f24'
  ctx.font = '650 54px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText(book.title, pad + 8, 186)

  ctx.fillStyle = '#5f6775'
  ctx.font = '400 21px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText(book.sub, pad + 8, 228)

  ctx.strokeStyle = '#dfe2e7'
  ctx.lineWidth = 1
  for (let index = 0; index < 4; index += 1) {
    const y = 330 + index * 38
    ctx.beginPath()
    ctx.moveTo(pad + 8, y)
    ctx.lineTo(cw - pad - 58 + (index % 2) * 38, y)
    ctx.stroke()
  }

  ctx.fillStyle = '#5f6775'
  ctx.font = '400 20px "SFMono-Regular", Consolas, monospace'
  const countLine =
    typeof book.count === 'string' ? book.count : `${book.count} 道 · 待复习 ${book.due}`
  ctx.fillText(countLine, pad + 8, ch - 70)

  for (let ix = 0; ix < 3; ix += 1) {
    for (let iy = 0; iy < 3; iy += 1) {
      const on = (ix === 0 && iy === 0) || (ix === 1 && iy === 1) || (ix === 2 && iy === 2)
      ctx.fillStyle = on ? book.accent : '#cfd3da'
      ctx.fillRect(cw - 78 + ix * 12, ch - 94 + iy * 12, 7, 7)
    }
  }
}

export function drawInsidePage(canvas: HTMLCanvasElement, book: NotebookAppearance): void {
  const scale = 2
  const cw = canvas.width / scale
  const ch = canvas.height / scale
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建内页画布')

  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.clearRect(0, 0, cw, ch)
  ctx.fillStyle = '#fbfaf5'
  ctx.fillRect(0, 0, cw, ch)

  ctx.fillStyle = book.accent
  ctx.globalAlpha = 0.16
  ctx.fillRect(46, 0, 3, ch)
  ctx.globalAlpha = 1

  ctx.fillStyle = '#1b1f24'
  ctx.font = '650 44px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText(book.title, 66, 132)

  ctx.fillStyle = '#5f6775'
  ctx.font = '400 20px "SFMono-Regular", Consolas, monospace'
  const countLine =
    typeof book.count === 'string' ? book.count : `${book.count} 道错题 · 待复习 ${book.due}`
  ctx.fillText(countLine, 66, 176)

  ctx.strokeStyle = '#dfe2e7'
  ctx.lineWidth = 1
  for (let index = 0; index < 9; index += 1) {
    const y = 244 + index * 34
    ctx.beginPath()
    ctx.moveTo(66, y)
    ctx.lineTo(cw - 92 + (index % 3) * 22, y)
    ctx.stroke()
  }

  ctx.fillStyle = '#9aa1ab'
  ctx.font = '400 18px "SFMono-Regular", Consolas, monospace'
  ctx.fillText('翻开 · 开始复习', 66, ch - 52)

  ctx.fillStyle = book.accent
  ctx.fillRect(cw - 74, ch - 66, 24, 24)
}

function disposeGroup(group: THREE.Group): void {
  const materials = new Set<THREE.Material>()
  group.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return
    object.geometry.dispose()
    const list = Array.isArray(object.material) ? object.material : [object.material]
    for (const material of list) materials.add(material)
  })
  for (const material of materials) {
    if (material instanceof THREE.MeshBasicMaterial) material.map?.dispose()
    material.dispose()
  }
}

/**
 * 建一本本子。group 直接加进场景；redraw 用于换书名/封面色，dispose 释放 GPU 资源。
 */
export function buildNotebook(
  book: NotebookAppearance,
  options: { anisotropy?: number } = {},
): NotebookHandle {
  const { W, H, R, COVER_T, PAGES_T, INSET } = NOTEBOOK
  const group = new THREE.Group()
  const shape = roundedRect(W, H, R)

  const edgeTexture = makeEdgeTexture()

  const pagesGeometry = new THREE.BoxGeometry(W - INSET * 2, H - INSET * 2, PAGES_T)
  const pageMaterial = new THREE.MeshBasicMaterial({ map: edgeTexture })
  group.add(new THREE.Mesh(pagesGeometry, pageMaterial))

  const coverGeometry = new THREE.ExtrudeGeometry(shape, {
    depth: COVER_T,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.01,
    bevelSegments: 2,
    curveSegments: 24,
  })
  coverGeometry.translate(-W / 2, -H / 2, 0)

  const coverMaterial = new THREE.MeshBasicMaterial({ color: book.cover, side: THREE.DoubleSide })

  const coverPivot = new THREE.Group()
  coverPivot.position.set(-W / 2, 0, PAGES_T / 2)
  group.add(coverPivot)

  const frontCover = new THREE.Mesh(coverGeometry, coverMaterial)
  frontCover.position.x = W / 2
  coverPivot.add(frontCover)

  const backCover = new THREE.Mesh(coverGeometry.clone(), coverMaterial)
  backCover.position.z = -PAGES_T / 2 - COVER_T
  group.add(backCover)

  const spineMaterial = new THREE.MeshBasicMaterial({ color: book.cover })
  const spineGeometry = new THREE.BoxGeometry(0.052, H, TOTAL_T)
  const spine = new THREE.Mesh(spineGeometry, spineMaterial)
  spine.position.set(-W / 2 + 0.026, 0, 0)
  group.add(spine)

  const insideCanvas = makeLabelCanvas()
  drawInsidePage(insideCanvas, book)
  const insideTexture = new THREE.CanvasTexture(insideCanvas)
  insideTexture.colorSpace = THREE.SRGBColorSpace
  insideTexture.anisotropy = options.anisotropy ?? 4
  const insideMaterial = new THREE.MeshBasicMaterial({ map: insideTexture })
  const inside = new THREE.Mesh(
    new THREE.PlaneGeometry(W - INSET * 2, H - INSET * 2),
    insideMaterial,
  )
  inside.position.z = PAGES_T / 2 + 0.004
  group.add(inside)

  const labelCanvas = makeLabelCanvas()
  drawLabel(labelCanvas, book)
  const labelTexture = new THREE.CanvasTexture(labelCanvas)
  labelTexture.colorSpace = THREE.SRGBColorSpace
  labelTexture.anisotropy = options.anisotropy ?? 4

  const labelMaterial = new THREE.MeshBasicMaterial({
    map: labelTexture,
    side: THREE.FrontSide,
  })
  labelMaterial.toneMapped = false
  const label = new THREE.Mesh(new THREE.PlaneGeometry(W, H), labelMaterial)
  label.position.set(W / 2, 0, COVER_T + 0.014)
  coverPivot.add(label)

  const ribbonMaterial = new THREE.MeshBasicMaterial({
    color: book.ribbon,
    side: THREE.DoubleSide,
  })
  const ribbon = new THREE.Mesh(new THREE.PlaneGeometry(0.085, 0.54), ribbonMaterial)
  ribbon.position.set(W / 2 + W * 0.26, H / 2 - 0.21, COVER_T + 0.018)
  coverPivot.add(ribbon)

  return {
    group,
    redraw(next: NotebookAppearance) {
      coverMaterial.color.set(next.cover)
      spineMaterial.color.set(next.cover)
      ribbonMaterial.color.set(next.ribbon)
      drawLabel(labelCanvas, next)
      labelTexture.needsUpdate = true
      drawInsidePage(insideCanvas, next)
      insideTexture.needsUpdate = true
    },
    setOpen(value: number) {
      const clamped = Math.max(0, Math.min(1, value))
      coverPivot.rotation.y = -clamped * Math.PI * 0.86
    },
    dispose() {
      disposeGroup(group)
    },
  }
}
