/**
 * 错题本的 3D 模型：与小纸同一套做法——纯色平涂、无光照。
 * 体积只分三层：前后封面、内页块、书脊；其余细节（书签、封面文字）都是贴图或薄片。
 * 描边不逐面贴图，由页面按渲染后的轮廓统一处理（见 question-book/index.html 的 book-ink 滤镜）。
 */

export const NOTEBOOK = {
  W: 1.66,
  H: 2.24,
  R: 0.07,
  COVER_T: 0.03,
  PAGES_T: 0.26,
  INSET: 0.05,
}

export const TOTAL_T = NOTEBOOK.PAGES_T + NOTEBOOK.COVER_T * 2

function roundedRect(THREE, w, h, r) {
  const s = new THREE.Shape()
  s.moveTo(0, 0)
  s.lineTo(w - r, 0)
  s.quadraticCurveTo(w, 0, w, r)
  s.lineTo(w, h - r)
  s.quadraticCurveTo(w, h, w - r, h)
  s.lineTo(0, h)
  s.lineTo(0, 0)
  return s
}

export function makeEdgeTexture(THREE) {
  const c = document.createElement('canvas')
  c.width = 64
  c.height = 512
  const ctx = c.getContext('2d')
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
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

export function makeLabelCanvas() {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 1376
  return c
}

export function drawLabel(canvas, book) {
  const scale = 2
  const cw = canvas.width / scale
  const ch = canvas.height / scale
  const ctx = canvas.getContext('2d')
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
  for (let i = 0; i < 4; i += 1) {
    const y = 330 + i * 38
    ctx.beginPath()
    ctx.moveTo(pad + 8, y)
    ctx.lineTo(cw - pad - 58 + (i % 2) * 38, y)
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

/**
 * 建一本本子。返回 group 与可热更新封面的 redraw(book)。
 */
export function buildNotebook(THREE, book, options = {}) {
  const { W, H, R, COVER_T, PAGES_T, INSET } = NOTEBOOK
  const group = new THREE.Group()
  const shape = roundedRect(THREE, W, H, R)

  const edgeTexture = options.edgeTexture ?? makeEdgeTexture(THREE)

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

  const coverMaterial = new THREE.MeshBasicMaterial({ color: book.cover })

  const frontCover = new THREE.Mesh(coverGeometry, coverMaterial)
  frontCover.position.z = PAGES_T / 2
  group.add(frontCover)

  const backCover = new THREE.Mesh(coverGeometry.clone(), coverMaterial)
  backCover.position.z = -PAGES_T / 2 - COVER_T
  group.add(backCover)

  const spineMaterial = new THREE.MeshBasicMaterial({ color: book.cover })
  const spineGeometry = new THREE.BoxGeometry(0.052, H, TOTAL_T)
  const spine = new THREE.Mesh(spineGeometry, spineMaterial)
  spine.position.set(-W / 2 + 0.026, 0, 0)
  group.add(spine)

  const labelCanvas = makeLabelCanvas()
  drawLabel(labelCanvas, book)
  const labelTexture = new THREE.CanvasTexture(labelCanvas)
  labelTexture.colorSpace = THREE.SRGBColorSpace
  labelTexture.anisotropy = options.anisotropy ?? 4

  const labelMaterial = new THREE.MeshBasicMaterial({
    map: labelTexture,
    side: THREE.DoubleSide,
  })
  labelMaterial.toneMapped = false
  const label = new THREE.Mesh(new THREE.PlaneGeometry(W, H), labelMaterial)
  label.position.z = PAGES_T / 2 + COVER_T + 0.014
  group.add(label)

  const ribbonMaterial = new THREE.MeshBasicMaterial({
    color: book.ribbon,
    side: THREE.DoubleSide,
  })
  const ribbon = new THREE.Mesh(new THREE.PlaneGeometry(0.085, 0.54), ribbonMaterial)
  ribbon.position.set(W * 0.26, H / 2 - 0.21, PAGES_T / 2 + COVER_T + 0.018)
  group.add(ribbon)

  return {
    group,
    labelTexture,
    redraw(next) {
      coverMaterial.color.set(next.cover)
      spineMaterial.color.set(next.cover)
      ribbonMaterial.color.set(next.ribbon)
      drawLabel(labelCanvas, next)
      labelTexture.needsUpdate = true
    },
  }
}
