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

const R = 92
const FIELD_REACH = 34
const EDGE_REACH = 32
const CAP_R = 13
const CAP_HALF = 34
// Fillet width of the smooth union; the visible neck radius is about a quarter of it.
const BLEND = 30
// Half-width of the anti-aliased boundary, in CSS px.
const AA = 0.75
// The part of the orb that falls on a card is drawn on the top layer at this
// share of the base opacity: a quarter of it.
const CARD_SHARE = 0.25

const MODES: Record<CursorOrbMode, ModeSpec> = {
  idle: { rgb: [40, 68, 146], alpha: 0.1, breath: 0.012, rate: 0.9 },
  thinking: { rgb: [74, 62, 150], alpha: 0.11, breath: 0.024, rate: 1.4 },
  generating: { rgb: [28, 68, 158], alpha: 0.115, breath: 0.04, rate: 2 },
  success: { rgb: [24, 92, 62], alpha: 0.1, breath: 0.014, rate: 1.1 },
  error: { rgb: [176, 78, 66], alpha: 0.11, breath: 0.01, rate: 1.2 },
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

  let enabled = false
  let raf = 0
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
  let shatter = 0
  let prevMode: CursorOrbMode = 'idle'
  let surfaceKey = ''
  let hoverEl: Element | null = null

  const mode = (): CursorOrbMode => options.mode?.() ?? 'idle'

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
    const next: Element[] = []
    scope.querySelectorAll(surfaceSelector).forEach((el) => {
      if (!el.closest('.cursor-orb')) next.push(el)
    })
    scope.querySelectorAll<HTMLElement>('*').forEach((el) => {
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
    }
  }

  function draw(now: number): void {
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
    if (!enabled) return

    if (now - lastScan > 1000) {
      lastScan = now
      scanSurfaces()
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

    if (active === 'error' && prevMode !== 'error') spawnBurst(st.x, st.y, R * st.scale)
    prevMode = active

    // Deep-to-pale wave while the AI is thinking or writing; otherwise still.
    const wave =
      active === 'generating'
        ? Math.sin(time * 2)
        : active === 'thinking'
          ? Math.sin(time * 1.35)
          : 0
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
    const rOrb = R * st.scale * breathe * (1 - 0.22 * shatter)

    const cardRects: CardRect[] = []
    for (const el of surfaces) {
      const r = el.getBoundingClientRect()
      cardRects.push({
        l: r.left - box.left,
        t: r.top - box.top,
        r: r.right - box.left,
        b: r.bottom - box.top,
      })
    }

    const targets = new Map<string, Capsule>()

    for (let i = 0; i < cardRects.length; i++) {
      const card = cardRects[i]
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
      // A short bump centred on the closest point, so the band reads as a droplet
      // on the edge instead of a long strip running along the whole border.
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

    const nearestEdge = [
      { gap: rx - rOrb, side: 'l' },
      { gap: vw - rx - rOrb, side: 'r' },
      { gap: ry - rOrb, side: 't' },
      { gap: vh - ry - rOrb, side: 'b' },
    ].sort((a, b) => a.gap - b.gap)[0]

    if (nearestEdge.gap < EDGE_REACH) {
      const near = smoothstep(clamp(1 - nearestEdge.gap / EDGE_REACH, 0, 1))
      const capR = CAP_R * near
      if (capR >= 1) {
        if (nearestEdge.side === 'l' || nearestEdge.side === 'r') {
          const x = nearestEdge.side === 'l' ? 0 : vw
          targets.set(`vp:${nearestEdge.side}`, {
            ax: x,
            ay: ry - CAP_HALF,
            bx: x,
            by: ry + CAP_HALF,
            r: capR,
          })
        } else {
          const y = nearestEdge.side === 't' ? 0 : vh
          targets.set(`vp:${nearestEdge.side}`, {
            ax: rx - CAP_HALF,
            ay: y,
            bx: rx + CAP_HALF,
            by: y,
            r: capR,
          })
        }
      }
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

    const intro = Math.min(1, (now - startedAt) / 900)
    const depthPulse = active === 'generating' ? 1 + 0.42 * wave : active === 'thinking' ? 1 + 0.3 * wave : 1
    const opacity = clamp(
      st.alpha *
        intro *
        st.presence *
        (1 + st.hover * 0.06) *
        (1 + st.breathAmp * 0.8 * Math.sin(st.phase)) *
        depthPulse *
        (1 - shatter),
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
      drawShards(topCtx, st.color)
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
      drawShards(topCtx, st.color)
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

    const paint = (target: CanvasRenderingContext2D, share: number, cardOnly: boolean): void => {
      const img = target.createImageData(fw, fh)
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

    paint(ctx, 1, false)
    if (topCtx) {
      paint(topCtx, CARD_SHARE, true)
      drawShards(topCtx, st.color)
    }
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
      target.beginPath()
      target.moveTo(0, 0)
      target.arc(0, 0, s.rad * (0.55 + 0.45 * life), s.a0, s.a1)
      target.closePath()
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

    raf = requestAnimationFrame(draw)
  })

  onBeforeUnmount(() => {
    cancelAnimationFrame(raf)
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
