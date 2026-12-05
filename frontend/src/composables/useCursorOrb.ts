import { onBeforeUnmount, onMounted, type Ref } from 'vue'

export type CursorOrbMode = 'idle' | 'thinking' | 'generating' | 'success' | 'error'

export interface CursorOrbOptions {
  mode?: () => CursorOrbMode
  surfaceSelector?: string
  topCanvas?: Ref<HTMLCanvasElement | null>
}

interface ModeSpec {
  rgb: [number, number, number]
  alpha: number
  breath: number
  rate: number
}

interface Capsule {
  ax: number
  ay: number
  bx: number
  by: number
  r: number
}

interface CardRect {
  l: number
  t: number
  r: number
  b: number
}

interface Shard {
  x: number
  y: number
  vx: number
  vy: number
  a0: number
  a1: number
  ang: number
  spin: number
  rad: number
  life: number
}

interface BodyDrop {
  ang: number
  dist: number
  r: number
  speed: number
  life: number
  decay: number
}

interface BodyState {
  el: HTMLElement
  phase: number
  hover: number
  scale: number
  scaleV: number
  drops: BodyDrop[]
}

interface LiquidBody {
  state: BodyState
  cx: number
  cy: number
  r: number
}

const BODY_RES = 0.72
const BODY_BLEND = 26
const BODY_ALPHA = 0.1
const BODY_WOBBLE = [0.03, 0.019, 0.011] as const

const R = 92
const FIELD_REACH = 34
const EDGE_REACH = 32
const CAP_R = 13
// Fillet width of the smooth union; the visible neck radius is about a quarter of it.
const BLEND = 30
// Half-width of the anti-aliased boundary, in CSS px.
const AA = 0.75
// The part of the orb that falls on a card is drawn on the top layer at this
// share of the base opacity: a quarter of it.
const CARD_SHARE = 0.25

const MODES: Record<CursorOrbMode, ModeSpec> = {
  idle: { rgb: [40, 68, 146], alpha: 0.11, breath: 0.012, rate: 0.9 },
  thinking: { rgb: [74, 62, 150], alpha: 0.125, breath: 0.024, rate: 1.4 },
  generating: { rgb: [28, 68, 158], alpha: 0.135, breath: 0.04, rate: 2 },
  success: { rgb: [24, 92, 62], alpha: 0.115, breath: 0.014, rate: 1.1 },
  error: { rgb: [176, 78, 66], alpha: 0.125, breath: 0.01, rate: 1.2 },
}

function modeWave(active: CursorOrbMode, time: number): number {
  if (active === 'generating') return Math.sin(time * 2)
  if (active === 'thinking') return Math.sin(time * 1.35)
  return 0
}

function modeDepth(active: CursorOrbMode, wave: number): number {
  if (active === 'generating') return 1 + 0.42 * wave
  if (active === 'thinking') return 1 + 0.3 * wave
  return 1
}

const HOVER_SELECTOR = 'a, button, [role="button"], label, input, textarea, select'

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v)
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const smoothstep = (t: number): number => t * t * (3 - 2 * t)

const segDist = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
  const vx = bx - ax
  const vy = by - ay
  const wx = px - ax
  const wy = py - ay
  const len2 = vx * vx + vy * vy
  let t = len2 ? (wx * vx + wy * vy) / len2 : 0
  t = clamp(t, 0, 1)
  const dx = wx - vx * t
  const dy = wy - vy * t
  return Math.sqrt(dx * dx + dy * dy)
}

/**
 * Polynomial smooth minimum (Inigo Quilez). Both inputs are signed distances, so
 * the result is the signed distance to the merged shape and a fillet of radius
 * k / 4 grows in the crook where two shapes meet.
 */
// Polynomial smooth minimum (Inigo Quilez) over two signed distances: the
// result is the signed distance of the merged shape, with a fillet of radius
// k / 4 in the crook where the two meet.
const smin = (a: number, b: number, k: number): number => {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1)
  return b + (a - b) * h - k * h * (1 - h)
}

export function useCursorOrb(
  canvasRef: Ref<HTMLCanvasElement | null>,
  options: CursorOrbOptions = {},
): void {
  const hoverQuery = window.matchMedia('(hover: hover) and (pointer: fine)')
  const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
  const surfaceSelector = `${options.surfaceSelector ?? ''}, .panel, [data-orb-surface]`
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .join(', ')
  // 只在可能是卡片的元素上做样式探测；之前的 querySelectorAll('*')
  // 每秒对整页每个节点跑一次 getComputedStyle，页面一大就会明显卡。
  const cardCandidateSelector = [
    '.panel',
    '[data-orb-surface]',
    '[class*="card"]',
    '[class*="panel"]',
    '[class*="paper"]',
    '[class*="sheet"]',
    '[class*="surface"]',
    '[class*="modal"]',
    '[class*="drawer"]',
    'section',
    'article',
    'aside',
  ].join(', ')

  let enabled = false
  let raf = 0
  let loopActive = false
  let last = 0
  let vw = 0
  let vh = 0
  let time = 0
  let startedAt = performance.now()
  let lastScan = 0

  const st = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    tx: 0,
    ty: 0,
    scale: 0.94,
    scaleV: 0,
    pressed: false,
    present: false,
    presence: 0,
    hover: 0,
    hoverTarget: 0,
    hoverCX: 0,
    hoverCY: 0,
    color: [40, 68, 146] as [number, number, number],
    alpha: 0.11,
    breathAmp: 0.012,
    breathRate: 0.9,
    phase: 0,
  }

  // Sticky bands persist between frames so a state change eases instead of
  // snapping; keyed by surface index plus side.
  const sticks = new Map<string, Capsule>()
  const surfaces: Element[] = []
  const shards: Shard[] = []
  const bodyEls: HTMLElement[] = []
  const bodyStates = new Map<HTMLElement, BodyState>()
  let bodyClock = 0
  let dropClock = 0
  let fieldCanvas: HTMLCanvasElement | null = null
  let fieldCtx2: CanvasRenderingContext2D | null = null
  let fieldData: ImageData | null = null
  let fieldArr: Float32Array | null = null
  let fieldW = 0
  let fieldH = 0
  let shatter = 0
  let prevMode: CursorOrbMode = 'idle'
  let surfaceKey = ''
  let hoverEl: Element | null = null

  const mode = (): CursorOrbMode => options.mode?.() ?? 'idle'
  const imageCache = new WeakMap<CanvasRenderingContext2D, { img: ImageData; w: number; h: number }>()

  const readCanvas = (): HTMLCanvasElement | null => canvasRef.value

  function resize(): void {
    const canvas = readCanvas()
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    vw = Math.max(1, Math.round(rect.width))
    vh = Math.max(1, Math.round(rect.height))
    if (canvas.width !== vw) canvas.width = vw
    if (canvas.height !== vh) canvas.height = vh
  }

  function scanSurfaces(): void {
    const canvas = readCanvas()
    if (!canvas) return
    const scope = canvas.parentElement ?? document.body
    const foundBodies = [...scope.querySelectorAll<HTMLElement>('[data-orb-body]')].filter(
      (el) => el.isConnected,
    )
    const keep = new Set(foundBodies)
    bodyEls.length = 0
    bodyEls.push(...foundBodies)
    for (const el of [...bodyStates.keys()]) {
      if (!keep.has(el)) bodyStates.delete(el)
    }
    foundBodies.forEach((el, index) => {
      if (bodyStates.has(el)) return
      bodyStates.set(el, {
        el,
        phase: index * 2.1 + 0.6,
        hover: 0,
        scale: 1,
        scaleV: 0,
        drops: [],
      })
    })
    const next: Element[] = []
    scope.querySelectorAll(surfaceSelector).forEach((el) => {
      if (!el.closest('.cursor-orb')) next.push(el)
    })
    scope.querySelectorAll<HTMLElement>(cardCandidateSelector).forEach((el) => {
      if (next.some((known) => known.contains(el))) return
      if (!isOpaqueCard(el)) return
      next.push(el)
    })

    const key = next.map((el) => el.className || el.tagName).join('|')
    if (key === surfaceKey) return
    surfaceKey = key
    surfaces.length = 0
    surfaces.push(...next)
    // A different set of cards means the stored bands no longer refer to them.
    sticks.clear()
  }

  function isOpaqueCard(el: HTMLElement): boolean {
    const rect = el.getBoundingClientRect()
    if (rect.width < 220 || rect.height < 48) return false
    const style = getComputedStyle(el)
    if (style.position === 'fixed' || style.position === 'sticky') return false
    if (style.display === 'none' || style.visibility === 'hidden') return false
    if (style.borderTopWidth === '0px' && style.boxShadow === 'none') return false
    const m = /^rgba?\(([^)]+)\)$/.exec(style.backgroundColor)
    if (!m) return false
    const parts = m[1].split(',').map((v) => parseFloat(v))
    const alpha = parts.length > 3 ? parts[3] : 1
    return alpha >= 0.9 && parts[0] >= 246 && parts[1] >= 246 && parts[2] >= 246
  }

  function toLocal(event: PointerEvent): { x: number; y: number } {
    const canvas = readCanvas()
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  function onPointerMove(event: PointerEvent): void {
    if (!enabled) return
    const target = toLocal(event)
    st.present = true
    st.tx = target.x
    st.ty = target.y
  }

  function onPointerDown(event: PointerEvent): void {
    if (!enabled) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const target = toLocal(event)
    st.present = true
    st.pressed = true
    st.tx = target.x
    st.ty = target.y
  }

  function onPointerUp(): void {
    st.pressed = false
  }

  function onPointerOver(event: PointerEvent): void {
    if (!enabled) return
    const target = event.target instanceof Element ? event.target.closest(HOVER_SELECTOR) : null
    if (target === hoverEl) return
    hoverEl = target
    st.hoverTarget = target ? 1 : 0
    if (target) {
      const rect = target.getBoundingClientRect()
      const local = canvasRef.value?.getBoundingClientRect()
      st.hoverCX = rect.left + rect.width / 2 - (local?.left ?? 0)
      st.hoverCY = rect.top + rect.height / 2 - (local?.top ?? 0)
    }
  }

  function onPointerOut(event: PointerEvent): void {
    if (!enabled) return
    const to = event.relatedTarget instanceof Element ? event.relatedTarget.closest(HOVER_SELECTOR) : null
    if (to) return
    hoverEl = null
    st.hoverTarget = 0
  }

  function onLeaveDocument(): void {
    st.present = false
    st.pressed = false
  }

  function onEnterDocument(): void {
    if (enabled) st.present = true
  }

  function applyEnvironment(): void {
    const reduce = reduceQuery.matches
    enabled = hoverQuery.matches && !reduce
    if (!enabled) {
      st.present = false
      st.pressed = false
      hoverEl = null
      st.hoverTarget = 0
      const canvas = readCanvas()
      if (canvas) canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
      stopLoop()
    } else if (!document.hidden) {
      startLoop()
    }
  }

  interface EdgeMirror {
    x: number
    y: number
    r: number
    blend: number
  }

  function edgeMirrors(rx: number, ry: number, r: number): EdgeMirror[] {
    const reach = EDGE_REACH + 96
    const nearOf = (gap: number): number => smoothstep(clamp(1 - gap / reach, 0, 1))
    const left = { gap: rx - r, x: -rx, y: ry, near: 0 }
    const right = { gap: vw - rx - r, x: 2 * vw - rx, y: ry, near: 0 }
    const top = { gap: ry - r, x: rx, y: -ry, near: 0 }
    const bottom = { gap: vh - ry - r, x: rx, y: 2 * vh - ry, near: 0 }
    const edges = [left, right, top, bottom]
    for (const edge of edges) edge.near = edge.gap < reach ? nearOf(edge.gap) : 0

    const out: EdgeMirror[] = []
    for (const edge of edges) {
      if (edge.near < 0.02) continue
      out.push({ x: edge.x, y: edge.y, r: r * (0.92 + 0.18 * edge.near), blend: 22 + 78 * edge.near })
    }

    const corners = [
      { a: left, b: top, x: -rx, y: -ry },
      { a: left, b: bottom, x: -rx, y: 2 * vh - ry },
      { a: right, b: top, x: 2 * vw - rx, y: -ry },
      { a: right, b: bottom, x: 2 * vw - rx, y: 2 * vh - ry },
    ]
    for (const corner of corners) {
      const near = Math.min(corner.a.near, corner.b.near)
      if (near < 0.02) continue
      out.push({ x: corner.x, y: corner.y, r: r * (0.92 + 0.18 * near), blend: 22 + 78 * near })
    }
    return out
  }

  function collectCardRects(box: DOMRect): CardRect[] {
    const rects: CardRect[] = []
    for (const el of surfaces) {
      const r = el.getBoundingClientRect()
      rects.push({
        l: r.left - box.left,
        t: r.top - box.top,
        r: r.right - box.left,
        b: r.bottom - box.top,
      })
    }
    return rects
  }

  function trackCapsules(
    rx: number,
    ry: number,
    rOrb: number,
    cardRects: CardRect[],
    dt: number,
  ): Capsule[] {
    const targets = new Map<string, Capsule>()

    for (let i = 0; i < cardRects.length; i++) {
      const card = cardRects[i]!
      const left = card.l
      const top = card.t
      const right = card.r
      const bottom = card.b

      const sd = Math.hypot(
        Math.max(left - rx, 0, rx - right),
        Math.max(top - ry, 0, ry - bottom),
      )
      const gap = sd - rOrb
      if (gap > FIELD_REACH) continue

      const near = smoothstep(clamp(1 - gap / FIELD_REACH, 0, 1))
      const capR = CAP_R * near
      if (capR < 1) continue

      const cx = clamp(rx, left, right)
      const cy = clamp(ry, top, bottom)
      const bandHalf = (d: number): number => {
        const c2 = rOrb * rOrb - d * d
        return clamp((c2 > 0 ? Math.sqrt(c2) : 0) * 0.38, 20, 42)
      }
      const addVertical = (side: string, x: number): void => {
        const half = bandHalf(Math.abs(x - rx))
        const y1 = Math.max(top, cy - half)
        const y2 = Math.min(bottom, cy + half)
        if (y2 - y1 > 1) targets.set(`${i}:${side}`, { ax: x, ay: y1, bx: x, by: y2, r: capR })
      }
      const addHorizontal = (side: string, y: number): void => {
        const half = bandHalf(Math.abs(y - ry))
        const x1 = Math.max(left, cx - half)
        const x2 = Math.min(right, cx + half)
        if (x2 - x1 > 1) targets.set(`${i}:${side}`, { ax: x1, ay: y, bx: x2, by: y, r: capR })
      }
      if (rx <= left) addVertical('l', left)
      else if (rx >= right) addVertical('r', right)
      if (ry <= top) addHorizontal('t', top)
      else if (ry >= bottom) addHorizontal('b', bottom)
    }

    const easeK = 1 - Math.exp(-dt / 0.075)
    for (const [key, s] of sticks) {
      const t = targets.get(key)
      s.r += ((t ? t.r : 0) - s.r) * easeK
      if (t) {
        s.ax += (t.ax - s.ax) * easeK
        s.ay += (t.ay - s.ay) * easeK
        s.bx += (t.bx - s.bx) * easeK
        s.by += (t.by - s.by) * easeK
      }
      if (!t && s.r < 0.5) sticks.delete(key)
    }
    for (const [key, t] of targets) {
      if (!sticks.has(key)) sticks.set(key, { ax: t.ax, ay: t.ay, bx: t.bx, by: t.by, r: 0 })
    }

    const capsules: Capsule[] = []
    for (const s of sticks.values()) {
      if (s.r > 0.5) capsules.push({ ax: s.ax, ay: s.ay, bx: s.bx, by: s.by, r: s.r })
    }
    return capsules
  }

  function startLoop(): void {
    if (loopActive || !enabled || document.hidden) return
    loopActive = true
    last = 0
    raf = requestAnimationFrame(draw)
  }

  function stopLoop(): void {
    loopActive = false
    if (raf) cancelAnimationFrame(raf)
    raf = 0
  }

  function onVisibilityChange(): void {
    if (document.hidden) stopLoop()
    else if (enabled) startLoop()
  }

  function draw(now: number): void {
    if (!loopActive) return
    const canvas = readCanvas()
    const ctx = canvas?.getContext('2d')
    raf = requestAnimationFrame(draw)
    if (!canvas || !ctx) return

    if (!last) last = now
    let dt = (now - last) / 1000
    last = now
    if (dt > 0.05) dt = 0.05
    if (dt <= 0.0001) return

    if (canvas.width !== vw || canvas.height !== vh) resize()
    if (now - lastScan > 1000) {
      lastScan = now
      scanSurfaces()
    }
    if (!enabled) {
      if (bodyEls.length) drawLiquid(ctx, now, dt, false, R * 0.94, [])
      return
    }

    const box = canvas.getBoundingClientRect()
    if (box.width < 1 || box.height < 1) return
    const cw = canvas.width
    const ch = canvas.height
    if (box.width !== cw || box.height !== ch) {
      vw = Math.round(box.width)
      vh = Math.round(box.height)
      canvas.width = vw
      canvas.height = vh
    }

    time += dt
    const active = mode()
    const cfg = MODES[active]

    if (active !== prevMode) {
      if (active === 'error') {
        spawnBurst(st.x, st.y, R * st.scale)
      } else if (active === 'success') {
        st.scaleV += 0.08
      }
      prevMode = active
    }

    // Deep-to-pale wave while the AI is thinking or writing; otherwise still.
    const wave = modeWave(active, time)
    let tr = cfg.rgb[0]
    let tg = cfg.rgb[1]
    let tb = cfg.rgb[2]
    if (active === 'generating') {
      const m = 0.5 + 0.5 * wave
      tr = lerp(22, 116, m)
      tg = lerp(62, 158, m)
      tb = lerp(148, 250, m)
    } else if (active === 'thinking') {
      const m = 0.5 + 0.5 * wave
      tr = lerp(54, 136, m)
      tg = lerp(44, 104, m)
      tb = lerp(138, 224, m)
    }
    const ck = 1 - Math.exp(-dt / 0.18)
    st.color[0] = lerp(st.color[0], tr, ck)
    st.color[1] = lerp(st.color[1], tg, ck)
    st.color[2] = lerp(st.color[2], tb, ck)
    st.alpha = lerp(st.alpha, cfg.alpha, ck)
    st.breathAmp = lerp(st.breathAmp, cfg.breath, ck)
    st.breathRate = lerp(st.breathRate, cfg.rate, ck)

    st.hover = lerp(st.hover, st.hoverTarget, 1 - Math.exp(-dt / 0.16))
    st.presence = lerp(st.presence, st.present ? 1 : 0, 1 - Math.exp(-dt / 0.22))

    const drift = (active === 'generating' ? 3 : 6) * (1 - st.hover * 0.7)
    let tx = clamp(st.tx + Math.sin(time * 0.7) * drift, 8, vw - 8)
    let ty = clamp(st.ty + Math.cos(time * 0.55) * drift * 0.7, 8, vh - 8)

    if (st.hover > 0.01) {
      tx += clamp(st.hoverCX - st.tx, -14, 14) * st.hover * 0.55
      ty += clamp(st.hoverCY - st.ty, -14, 14) * st.hover * 0.55
      tx = clamp(tx, 8, vw - 8)
      ty = clamp(ty, 8, vh - 8)
    }

    const W = 13
    const Z = 0.7
    st.vx += (W * W * (tx - st.x) - 2 * Z * W * st.vx) * dt
    st.vy += (W * W * (ty - st.y) - 2 * Z * W * st.vy) * dt
    st.x += st.vx * dt
    st.y += st.vy * dt
    if (!Number.isFinite(st.x) || !Number.isFinite(st.y)) {
      st.x = tx
      st.y = ty
      st.vx = 0
      st.vy = 0
    }

    const SW = 18
    const SZ = 0.32
    const targetScale = st.pressed ? 1.16 : 1 - st.hover * 0.055
    st.scaleV += (SW * SW * (targetScale - st.scale) - 2 * SZ * SW * st.scaleV) * dt
    st.scale += st.scaleV * dt
    st.scale = clamp(st.scale, 0.55, 1.5)

    st.phase += dt * st.breathRate
    const breathe = 1 + st.breathAmp * Math.sin(st.phase)
    const rx = st.x
    const ry = st.y
    shatter = Math.max(0, shatter - dt / 0.5)
    const regrow = smoothstep(1 - shatter)
    const rRaw = R * st.scale * breathe * (0.28 + 0.72 * regrow)
    const rOrb = rRaw
    const mirrors = edgeMirrors(rx, ry, rRaw)

    if (bodyEls.length) {
      drawLiquid(ctx, now, dt, true, rOrb, mirrors)
      return
    }

    const cardRects = collectCardRects(box)
    const capsules = trackCapsules(rx, ry, rOrb, cardRects, dt)

    const intro = Math.min(1, (now - startedAt) / 900)
    const depthPulse = modeDepth(active, wave)
    const opacity = clamp(
      st.alpha *
        intro *
        st.presence *
        (1 + st.hover * 0.06) *
        (1 + st.breathAmp * 0.8 * Math.sin(st.phase)) *
        depthPulse *
        regrow,
      0,
      1,
    )

    const top = options.topCanvas?.value ?? null
    const topCtx = top?.getContext('2d') ?? null
    ctx.clearRect(0, 0, cw, ch)
    if (top && topCtx) {
      if (top.width !== cw || top.height !== ch) {
        top.width = cw
        top.height = ch
      }
      topCtx.clearRect(0, 0, cw, ch)
    }

    stepShards(dt)

    if (opacity <= 0.001) {
      drawShards(topCtx, active === 'error' ? MODES.error.rgb : st.color)
      return
    }

    const pad = rOrb + BLEND + CAP_R + 24
    const x0 = Math.max(0, Math.floor(rx - pad))
    const y0 = Math.max(0, Math.floor(ry - pad))
    const x1 = Math.min(cw, Math.ceil(rx + pad))
    const y1 = Math.min(ch, Math.ceil(ry + pad))
    const fw = x1 - x0
    const fh = y1 - y0
    if (fw <= 0 || fh <= 0) {
      drawShards(topCtx, active === 'error' ? MODES.error.rgb : st.color)
      return
    }

    const cr = st.color[0] | 0
    const cg = st.color[1] | 0
    const cb = st.color[2] | 0
    const alphaScale = opacity * 255
    const invAA = 0.5 / AA

    // The mask is only needed by the top layer, which paints the part of the orb
    // that falls on a card.
    const onCard = (px: number, py: number): boolean => {
      for (const c of cardRects) {
        if (px < c.l || px > c.r || py < c.t || py > c.b) continue
        const ix = clamp(px, c.l + 10, c.r - 10)
        const iy = clamp(py, c.t + 10, c.b - 10)
        const mx = px - ix
        const my = py - iy
        if (mx * mx + my * my <= 100) return true
      }
      return false
    }

    const paint = (
      target: CanvasRenderingContext2D,
      share: number,
      cardOnly: boolean,
      mirrors: EdgeMirror[],
    ): void => {
      let cached = imageCache.get(target)
      if (!cached || cached.w !== fw || cached.h !== fh) {
        cached = { img: target.createImageData(fw, fh), w: fw, h: fh }
        imageCache.set(target, cached)
      } else {
        cached.img.data.fill(0)
      }
      const img = cached.img
      const data = img.data
      for (let y = 0; y < fh; y++) {
        const py = y0 + y
        const dy = py - ry
        for (let x = 0; x < fw; x++) {
          const px = x0 + x
          if (cardOnly && !onCard(px, py)) continue
          const dx = px - rx

          // Signed distance to the disc, smooth-unioned with every sticky band:
          // one liquid surface with a filleted neck, not two discs butted together.
          let d = Math.sqrt(dx * dx + dy * dy) - rOrb
          for (const m of mirrors) {
            const mx = px - m.x
            const my = py - m.y
            d = smin(d, Math.sqrt(mx * mx + my * my) - m.r, m.blend)
          }
          for (const cap of capsules) {
            d = smin(d, segDist(px, py, cap.ax, cap.ay, cap.bx, cap.by) - cap.r, BLEND)
          }
          if (d >= AA) continue

          const cov = clamp(0.5 - d * invAA, 0, 1)
          const dens = 0.78 + 0.22 * clamp(-d / rOrb, 0, 1)
          const i = (y * fw + x) * 4
          data[i] = cr
          data[i + 1] = cg
          data[i + 2] = cb
          data[i + 3] = Math.min(255, cov * dens * alphaScale * share)
        }
      }
      target.putImageData(img, x0, y0)
    }

    paint(ctx, 1, false, mirrors)
    if (topCtx) {
      paint(topCtx, CARD_SHARE, true, mirrors)
      drawShards(topCtx, active === 'error' ? MODES.error.rgb : st.color)
    }
  }

  function dropRadius(drop: BodyDrop): number {
    return drop.r * (0.72 + 0.28 * drop.life) * clamp(drop.life / 0.1, 0, 1)
  }

  function bodyRadius(body: LiquidBody, nx: number, ny: number): number {
    const state = body.state
    const x2 = nx * nx
    const y2 = ny * ny
    const x3 = x2 * nx
    const y3 = y2 * ny
    const s2 = 2 * nx * ny
    const c2 = x2 - y2
    const s3 = 3 * ny - 4 * y3
    const c3 = 4 * x3 - 3 * nx
    const s5 = 16 * y3 * y2 - 20 * y3 + 5 * ny
    const c5 = 16 * x3 * x2 - 20 * x3 + 5 * nx
    const p1 = Math.cos(bodyClock * 0.7 + state.phase)
    const p2 = Math.cos(-bodyClock * 0.45 + state.phase * 2.1)
    const p3 = Math.cos(bodyClock * 0.3 + state.phase * 3.3)
    const q1 = Math.sin(bodyClock * 0.7 + state.phase)
    const q2 = Math.sin(-bodyClock * 0.45 + state.phase * 2.1)
    const q3 = Math.sin(bodyClock * 0.3 + state.phase * 3.3)
    const w =
      BODY_WOBBLE[0] * (s3 * p1 + c3 * q1) +
      BODY_WOBBLE[1] * (s5 * p2 + c5 * q2) +
      BODY_WOBBLE[2] * (s2 * p3 + c2 * q3)
    const gain = 1 - 0.55 * state.hover
    return body.r * state.scale * (1 + gain * w)
  }

  /**
   * 页面上的液体圆（[data-orb-body]）和光球共用一套材质与同一个距离场：
   * 光球靠近时和圆并成一块，不再用一条页面专属的球。
   */
  function drawLiquid(
    ctx: CanvasRenderingContext2D,
    now: number,
    dt: number,
    pointerOn: boolean,
    rOrb: number,
    mirrors: EdgeMirror[],
  ): void {
    const canvas = readCanvas()
    if (!canvas) return
    const cw = canvas.width
    const ch = canvas.height
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, cw, ch)
    bodyClock += dt

    const box = canvas.getBoundingClientRect()
    const bodies: LiquidBody[] = []
    for (const el of bodyEls) {
      const state = bodyStates.get(el)
      if (!state) continue
      const rect = el.getBoundingClientRect()
      const r = rect.width / 2
      if (r < 2) continue
      const cx = rect.left - box.left + r
      const cy = rect.top - box.top + r
      const near =
        pointerOn && Math.hypot(st.tx - cx, st.ty - cy) <= r * state.scale
      const selected = el.classList.contains('is-selected')
      const target = near || el.classList.contains('is-hover') ? 1 : 0
      state.hover += (target - state.hover) * (1 - Math.exp(-dt / 0.09))
      const targetScale = 1 + 0.055 * Math.max(state.hover, selected ? 1 : 0)
      if (!pointerOn) {
        state.scale = 1
        state.scaleV = 0
      } else {
        state.scaleV += (150 * (targetScale - state.scale) - 8.5 * state.scaleV) * dt
        state.scale += state.scaleV * dt
      }
      bodies.push({ state, cx, cy, r })
    }
    if (!bodies.length) return

    if (pointerOn) {
      dropClock += dt
      if (dropClock > 1.05) {
        dropClock = 0
        for (const body of bodies) {
          const state = body.state
          if (state.hover > 0.5 || state.el.classList.contains('is-selected')) continue
          if (state.drops.length >= 2) continue
          state.drops.push({
            ang: Math.random() * Math.PI * 2,
            dist: Math.random() * 8,
            r: 20 + Math.random() * 14,
            speed: 30 + Math.random() * 16,
            life: 1,
            decay: 1 / (7.5 + Math.random() * 2),
          })
        }
      }
    }

    const intro = Math.min(1, (now - startedAt) / 900)
    const orbOn = pointerOn && st.presence > 0.02
    const active = mode()
    const depthPulse = modeDepth(active, modeWave(active, time))
    const breathe = 1 + st.breathAmp * 0.8 * Math.sin(st.phase)
    const alpha = clamp(
      st.alpha * intro * st.presence * breathe * depthPulse * smoothstep(1 - shatter),
      0,
      1,
    )
    const baseAlpha = Math.max(alpha, BODY_ALPHA * intro)
    const cardRects = pointerOn ? collectCardRects(box) : []
    const capsules = pointerOn ? trackCapsules(st.x, st.y, rOrb, cardRects, dt) : []

    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    const grow = (x: number, y: number, rr: number): void => {
      minX = Math.min(minX, x - rr)
      minY = Math.min(minY, y - rr)
      maxX = Math.max(maxX, x + rr)
      maxY = Math.max(maxY, y + rr)
    }
    for (const body of bodies) {
      grow(body.cx, body.cy, body.r * 1.2 + 60)
      for (const drop of body.state.drops) {
        const dx = body.cx + Math.cos(drop.ang) * drop.dist
        const dy = body.cy + Math.sin(drop.ang) * drop.dist
        grow(dx, dy, drop.r + BODY_BLEND + 20)
      }
    }
    if (orbOn) grow(st.x, st.y, rOrb + BODY_BLEND + 20)
    for (const m of mirrors) grow(m.x, m.y, m.r + m.blend + 20)
    for (const cap of capsules) {
      grow(Math.min(cap.ax, cap.bx), Math.min(cap.ay, cap.by), cap.r + BODY_BLEND + 16)
      grow(Math.max(cap.ax, cap.bx), Math.max(cap.ay, cap.by), cap.r + BODY_BLEND + 16)
    }
    minX = Math.max(0, Math.floor(minX))
    minY = Math.max(0, Math.floor(minY))
    maxX = Math.min(cw, Math.ceil(maxX))
    maxY = Math.min(ch, Math.ceil(maxY))
    const bw = maxX - minX
    const bh = maxY - minY
    if (bw <= 0 || bh <= 0) return

    const fw = Math.max(1, Math.round(bw * BODY_RES))
    const fh = Math.max(1, Math.round(bh * BODY_RES))
    if (!fieldCanvas) {
      fieldCanvas = document.createElement('canvas')
      fieldCtx2 = fieldCanvas.getContext('2d')
    }
    if (!fieldCtx2) return
    if (fw !== fieldW || fh !== fieldH) {
      fieldW = fw
      fieldH = fh
      fieldArr = new Float32Array(fw * fh)
      fieldCanvas.width = fw
      fieldCanvas.height = fh
      fieldData = fieldCtx2.createImageData(fw, fh)
    }
    if (!fieldArr || !fieldData) return
    const arr = fieldArr
    arr.fill(1e9)

    for (const body of bodies) {
      const rr = bodyRadius(body, 1, 0) * 1.1 + BODY_BLEND + 14
      const bx0 = Math.max(0, Math.floor((body.cx - rr - minX) * BODY_RES))
      const by0 = Math.max(0, Math.floor((body.cy - rr - minY) * BODY_RES))
      const bx1 = Math.min(fw, Math.ceil((body.cx + rr - minX) * BODY_RES))
      const by1 = Math.min(fh, Math.ceil((body.cy + rr - minY) * BODY_RES))
      for (let j = by0; j < by1; j++) {
        const py = minY + (j + 0.5) / BODY_RES
        for (let i = bx0; i < bx1; i++) {
          const px = minX + (i + 0.5) / BODY_RES
          const dx = px - body.cx
          const dy = py - body.cy
          const len = Math.sqrt(dx * dx + dy * dy) + 1e-6
          const rad = bodyRadius(body, dx / len, dy / len)
          const idx = j * fw + i
          arr[idx] = smin(arr[idx] ?? 1e9, len - rad, BODY_BLEND)
        }
      }
      for (const drop of body.state.drops) {
        const dx = body.cx + Math.cos(drop.ang) * drop.dist
        const dy = body.cy + Math.sin(drop.ang) * drop.dist
        const dr = dropRadius(drop)
        const rr2 = dr + BODY_BLEND + 10
        const ex0 = Math.max(0, Math.floor((dx - rr2 - minX) * BODY_RES))
        const ey0 = Math.max(0, Math.floor((dy - rr2 - minY) * BODY_RES))
        const ex1 = Math.min(fw, Math.ceil((dx + rr2 - minX) * BODY_RES))
        const ey1 = Math.min(fh, Math.ceil((dy + rr2 - minY) * BODY_RES))
        for (let j = ey0; j < ey1; j++) {
          const py = minY + (j + 0.5) / BODY_RES
          for (let i = ex0; i < ex1; i++) {
            const px = minX + (i + 0.5) / BODY_RES
            const dd = Math.hypot(px - dx, py - dy) - dr
            const idx = j * fw + i
            arr[idx] = smin(arr[idx] ?? 1e9, dd, BODY_BLEND)
          }
        }
      }
    }

    if (orbOn) {
      const rr = rOrb + BODY_BLEND + 14
      const ox0 = Math.max(0, Math.floor((st.x - rr - minX) * BODY_RES))
      const oy0 = Math.max(0, Math.floor((st.y - rr - minY) * BODY_RES))
      const ox1 = Math.min(fw, Math.ceil((st.x + rr - minX) * BODY_RES))
      const oy1 = Math.min(fh, Math.ceil((st.y + rr - minY) * BODY_RES))
      for (let j = oy0; j < oy1; j++) {
        const py = minY + (j + 0.5) / BODY_RES
        for (let i = ox0; i < ox1; i++) {
          const px = minX + (i + 0.5) / BODY_RES
          const dd = Math.hypot(px - st.x, py - st.y) - rOrb
          const idx = j * fw + i
          arr[idx] = smin(arr[idx] ?? 1e9, dd, BODY_BLEND)
        }
      }
    }

    for (const m of mirrors) {
      const rr = m.r + m.blend + 14
      const mx0 = Math.max(0, Math.floor((m.x - rr - minX) * BODY_RES))
      const my0 = Math.max(0, Math.floor((m.y - rr - minY) * BODY_RES))
      const mx1 = Math.min(fw, Math.ceil((m.x + rr - minX) * BODY_RES))
      const my1 = Math.min(fh, Math.ceil((m.y + rr - minY) * BODY_RES))
      for (let j = my0; j < my1; j++) {
        const py = minY + (j + 0.5) / BODY_RES
        for (let i = mx0; i < mx1; i++) {
          const px = minX + (i + 0.5) / BODY_RES
          const dd = Math.hypot(px - m.x, py - m.y) - m.r
          const idx = j * fw + i
          arr[idx] = smin(arr[idx] ?? 1e9, dd, m.blend)
        }
      }
    }

    for (const cap of capsules) {
      const rr = cap.r + BODY_BLEND + 10
      const cx0 = Math.max(0, Math.floor((Math.min(cap.ax, cap.bx) - rr - minX) * BODY_RES))
      const cy0 = Math.max(0, Math.floor((Math.min(cap.ay, cap.by) - rr - minY) * BODY_RES))
      const cx1 = Math.min(fw, Math.ceil((Math.max(cap.ax, cap.bx) + rr - minX) * BODY_RES))
      const cy1 = Math.min(fh, Math.ceil((Math.max(cap.ay, cap.by) + rr - minY) * BODY_RES))
      for (let j = cy0; j < cy1; j++) {
        const py = minY + (j + 0.5) / BODY_RES
        for (let i = cx0; i < cx1; i++) {
          const px = minX + (i + 0.5) / BODY_RES
          const dd = segDist(px, py, cap.ax, cap.ay, cap.bx, cap.by) - cap.r
          const idx = j * fw + i
          arr[idx] = smin(arr[idx] ?? 1e9, dd, BODY_BLEND)
        }
      }
    }

    const data = fieldData.data
    data.fill(0)
    const data32 = new Uint32Array(data.buffer)
    const cr = st.color[0] | 0
    const cg = st.color[1] | 0
    const cb = st.color[2] | 0
    const color = (255 << 24) | (cb << 16) | (cg << 8) | cr
    const denom = Math.max(rOrb, ...bodies.map((body) => body.r))

    for (let j = 0; j < fh; j++) {
      const py = minY + (j + 0.5) / BODY_RES
      for (let i = 0; i < fw; i++) {
        const idx = j * fw + i
        const d = arr[idx] ?? 1e9
        if (d > 1.2) {
          data32[idx] = 0
          continue
        }
        const px = minX + (i + 0.5) / BODY_RES
        const cov = clamp(0.5 - d, 0, 1)
        let a = baseAlpha
        for (const body of bodies) {
          const boost = 0.1 * Math.max(body.state.hover, body.state.el.classList.contains('is-selected') ? 1 : 0)
          if (boost <= 0.002) continue
          const reach = body.r * body.state.scale + 34
          const dist = Math.hypot(px - body.cx, py - body.cy)
          if (dist > reach) continue
          a += boost * clamp((reach - dist) / 34, 0, 1)
        }
        const dens = 0.78 + 0.22 * clamp(-d / denom, 0, 1)
        const a8 = Math.min(255, Math.round(a * cov * dens * 255))
        data32[idx] = a8 === 0 ? 0 : (a8 << 24) | (color & 0xffffff)
      }
    }

    fieldCtx2.putImageData(fieldData, 0, 0)
    ctx.imageSmoothingEnabled = true
    ctx.drawImage(fieldCanvas, minX, minY, bw, bh)

    const top = options.topCanvas?.value ?? null
    const topCtx = top?.getContext('2d') ?? null
    if (top && topCtx) {
      if (top.width !== cw || top.height !== ch) {
        top.width = cw
        top.height = ch
      }
      topCtx.clearRect(0, 0, cw, ch)
      if (cardRects.length) {
        const topImg = topCtx.createImageData(fw, fh)
        const src = fieldData.data
        const dst = topImg.data
        for (let j = 0; j < fh; j++) {
          const py = minY + (j + 0.5) / BODY_RES
          for (let i = 0; i < fw; i++) {
            const px = minX + (i + 0.5) / BODY_RES
            let on = false
            for (const card of cardRects) {
              if (px < card.l || px > card.r || py < card.t || py > card.b) continue
              const ix = clamp(px, card.l + 10, card.r - 10)
              const iy = clamp(py, card.t + 10, card.b - 10)
              const mx = px - ix
              const my = py - iy
              if (mx * mx + my * my <= 100) {
                on = true
                break
              }
            }
            if (!on) continue
            const idx = (j * fw + i) * 4
            const a = src[idx + 3] ?? 0
            dst[idx] = src[idx] ?? 0
            dst[idx + 1] = src[idx + 1] ?? 0
            dst[idx + 2] = src[idx + 2] ?? 0
            dst[idx + 3] = Math.round(a * CARD_SHARE)
          }
        }
        topCtx.putImageData(topImg, minX, minY)
      }
    }

    for (const body of bodies) {
      const state = body.state
      if (!pointerOn) continue
      for (let i = state.drops.length - 1; i >= 0; i--) {
        const drop = state.drops[i]!
        drop.dist += drop.speed * dt
        drop.life -= drop.decay * dt
        const x = body.cx + Math.cos(drop.ang) * drop.dist
        const y = body.cy + Math.sin(drop.ang) * drop.dist
        const outside = x < 0 || y < 0 || x > cw || y > ch
        if (drop.life <= 0 || outside) state.drops.splice(i, 1)
      }
    }

    if (pointerOn) {
      stepShards(dt)
      drawShards(topCtx, active === 'error' ? MODES.error.rgb : st.color)
    }
  }

  function roundedPolygon(
    target: CanvasRenderingContext2D,
    points: Array<{ x: number; y: number }>,
    radius: number,
  ): void {
    const count = points.length
    if (count < 3) return
    target.beginPath()
    for (let i = 0; i < count; i++) {
      const prev = points[(i - 1 + count) % count]!
      const curr = points[i]!
      const next = points[(i + 1) % count]!
      const inX = prev.x - curr.x
      const inY = prev.y - curr.y
      const outX = next.x - curr.x
      const outY = next.y - curr.y
      const inLen = Math.hypot(inX, inY) || 1
      const outLen = Math.hypot(outX, outY) || 1
      const corner = Math.min(radius, inLen / 2, outLen / 2)
      const startX = curr.x + (inX / inLen) * corner
      const startY = curr.y + (inY / inLen) * corner
      const endX = curr.x + (outX / outLen) * corner
      const endY = curr.y + (outY / outLen) * corner
      if (i === 0) target.moveTo(startX, startY)
      else target.lineTo(startX, startY)
      target.quadraticCurveTo(curr.x, curr.y, endX, endY)
    }
    target.closePath()
  }

  function spawnBurst(cx: number, cy: number, radius: number): void {
    shatter = 1
    const pieces = 8
    for (let i = 0; i < pieces; i++) {
      const a0 = (i / pieces) * Math.PI * 2
      const a1 = a0 + (Math.PI * 2) / pieces
      const mid = (a0 + a1) / 2
      const speed = 130 + Math.random() * 190
      shards.push({
        x: cx,
        y: cy,
        vx: Math.cos(mid) * speed,
        vy: Math.sin(mid) * speed,
        a0,
        a1,
        ang: 0,
        spin: (Math.random() - 0.5) * 1.6,
        rad: radius * (0.82 + Math.random() * 0.18),
        life: 1,
      })
    }
  }

  function stepShards(dt: number): void {
    for (let i = shards.length - 1; i >= 0; i--) {
      const s = shards[i]
      s.x += s.vx * dt
      s.y += s.vy * dt
      const drag = 1 - Math.min(1, 2.4 * dt)
      s.vx *= drag
      s.vy = s.vy * drag + 120 * dt
      s.ang += s.spin * dt
      s.life -= dt / 0.62
      if (s.life <= 0) shards.splice(i, 1)
    }
  }

  function drawShards(
    target: CanvasRenderingContext2D | null,
    color: [number, number, number],
  ): void {
    if (!target || !shards.length) return
    target.fillStyle = `rgb(${color[0] | 0}, ${color[1] | 0}, ${color[2] | 0})`
    for (const s of shards) {
      const life = Math.max(0, s.life)
      target.save()
      target.translate(s.x, s.y)
      target.rotate(s.ang)
      target.globalAlpha = life * 0.55
      const rad = s.rad * (0.55 + 0.45 * life)
      const points: Array<{ x: number; y: number }> = [{ x: 0, y: 0 }]
      const steps = 4
      for (let k = 0; k <= steps; k++) {
        const angle = s.a0 + ((s.a1 - s.a0) * k) / steps
        points.push({ x: Math.cos(angle) * rad, y: Math.sin(angle) * rad })
      }
      roundedPolygon(target, points, rad * 0.2)
      target.fill()
      target.restore()
    }
    target.globalAlpha = 1
  }

  onMounted(() => {
    const canvas = readCanvas()
    if (!canvas) return
    startedAt = performance.now()
    const rect = canvas.getBoundingClientRect()
    st.x = rect.width * 0.6
    st.y = rect.height * 0.35
    st.tx = st.x
    st.ty = st.y
    resize()
    scanSurfaces()
    applyEnvironment()

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerUp)
    window.addEventListener('blur', onLeaveDocument)
    window.addEventListener('focus', onEnterDocument)
    window.addEventListener('resize', resize)
    document.documentElement.addEventListener('mouseleave', onLeaveDocument)
    document.documentElement.addEventListener('mouseenter', onEnterDocument)
    document.addEventListener('pointerover', onPointerOver)
    document.addEventListener('pointerout', onPointerOut)
    hoverQuery.addEventListener('change', applyEnvironment)
    reduceQuery.addEventListener('change', applyEnvironment)
    document.addEventListener('visibilitychange', onVisibilityChange)

    startLoop()
  })

  onBeforeUnmount(() => {
    stopLoop()
    document.removeEventListener('visibilitychange', onVisibilityChange)
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerdown', onPointerDown)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerUp)
    window.removeEventListener('blur', onLeaveDocument)
    window.removeEventListener('focus', onEnterDocument)
    window.removeEventListener('resize', resize)
    document.documentElement.removeEventListener('mouseleave', onLeaveDocument)
    document.documentElement.removeEventListener('mouseenter', onEnterDocument)
    document.removeEventListener('pointerover', onPointerOver)
    document.removeEventListener('pointerout', onPointerOut)
    hoverQuery.removeEventListener('change', applyEnvironment)
    reduceQuery.removeEventListener('change', applyEnvironment)
    sticks.clear()
  })
}
