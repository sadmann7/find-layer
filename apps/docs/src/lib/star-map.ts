import { createTextLayer } from "find-layer"
import {
  combine,
  cross,
  dot,
  getAngle,
  getMiddle,
  normalize,
  slerp,
  toVector,
  type Figure,
  type Sky,
  type Vector,
} from "@/lib/sky"
import { createStarPoints, type View } from "@/lib/star-points"

interface StarMapOptions {
  canvas: HTMLCanvasElement
  points: HTMLCanvasElement
  frame: HTMLElement
  finder: HTMLElement
  track: HTMLElement
  sky: Sky
  signal: AbortSignal
  onFind: (isFirstInFigure: boolean) => void
  onPreviewEnd: () => void
}

interface Camera {
  look: Vector
  fov: number
}

interface Flight {
  from: Camera
  to: Camera
  start: number
  ms: number
  isManual: boolean
}

interface Edge {
  from: number
  to: number
  start: number
}

interface Drawing extends Figure {
  visited: Set<number>
  edges: Edge[]
}

const ROW = 32
const LABEL_GAP = 26
const EDGE_MARGIN = 12
const MIN_FOV = 10
const MAX_FOV = 110
// Up points at the pole, so a view centered on it would spin.
const MAX_HEIGHT = Math.sin((85 * Math.PI) / 180)
const NORTH: Vector = [0, 0, 1]
const DRIFT_SETTLE = 45_000
const PULSE_SETTLE = 1500
const FADE_SETTLE = 470
const PREVIEW_STEP = 1400
const PREVIEW_FINALE = 3500
const NAV_HEIGHT = 56
const YELLOW = "#ffd257"

const labelOffsets: Record<string, [x: number, y: number]> = {
  Megrez: [-34, -14],
  Alkaid: [-14, 26],
  Mizar: [-10, 26],
  Alioth: [-12, 26],
  Mintaka: [14, -6],
  Betelgeuse: [-88, -8],
  Bellatrix: [14, -4],
  Alnitak: [-58, 14],
  Alnilam: [16, 16],
  Saiph: [-52, 10],
}

export function createStarMap({
  canvas,
  points,
  frame,
  finder,
  track,
  sky,
  signal,
  onFind,
  onPreviewEnd,
}: StarMapOptions) {
  const { stars, lines } = sky
  const context = canvas.getContext("2d")!
  const starPoints = createStarPoints(points, sky)
  if (!starPoints) return null
  const { draw: drawPoints, restore } = starPoints
  const { fontFamily } = getComputedStyle(canvas)
  const isBlink = navigator.vendor === "Google Inc."
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)")
  const drawings: Drawing[] = sky.figures.map((figure) => ({
    ...figure,
    visited: new Set(),
    edges: [],
  }))
  const inFigures = new Set(sky.figures.flatMap(({ path }) => path))
  // The first row is blank, so nothing is found until Find scrolls.
  const rows = [
    undefined,
    ...inFigures,
    ...stars.map((_, star) => star).filter((star) => !inFigures.has(star)),
  ]
  const getText = (row: number) => stars[rows[row] ?? -1]?.text ?? ""

  const opening = performance.now()
  let camera: Camera = { look: toVector(96, 8), fov: 88 }
  let flight: Flight | undefined
  let row = 0
  let foundAt = 0
  const label = { left: 0, top: 0, width: 0 }
  let finale: { start: number; to: Camera } | undefined
  let preview: { row: number; next: number; covered: number } | undefined
  let fade = { from: 0, to: 0, start: 0 }
  let request = 0
  let hasDrawn = false
  let movesUntil = 0

  let width = 0
  let height = 0
  let ratio = 1
  let view = getView()
  const point = { x: 0, y: 0 }

  const pointers = new Map<number, PointerEvent>()
  const resizeObserver = new ResizeObserver(onResize)
  resizeObserver.observe(canvas)
  points.addEventListener("webglcontextlost", preventDefault, { signal })
  points.addEventListener("webglcontextrestored", onRestore, { signal })
  finder.addEventListener("scroll", onScroll, { signal })
  canvas.addEventListener("wheel", onWheel, { signal, passive: false })
  canvas.addEventListener("pointerdown", onPointerDown, { signal })
  canvas.addEventListener("pointermove", onPointerMove, { signal })
  canvas.addEventListener("pointerup", onPointerEnd, { signal })
  canvas.addEventListener("pointercancel", onPointerEnd, { signal })
  keepDrawing(0)
  signal.addEventListener("abort", () => {
    cancelAnimationFrame(request)
    resizeObserver.disconnect()
  })
  return { addLayer, playPreview, stopPreview }

  function addLayer() {
    track.style.height = `${rows.length * ROW}px`
    const layer = createTextLayer({
      container: track,
      scrollElement: finder,
      count: rows.length,
      rowHeight: ROW,
      getText,
    })
    return () => {
      layer.destroy()
      preview = undefined
      row = 0
      finder.scrollTop = 0
      track.style.height = ""
      finale = undefined
      fade = { from: 0, to: 0, start: 0 }
      drawings.forEach(clear)
      keepDrawing(0)
    }
  }

  function playPreview(covered: number) {
    drawings.forEach(clear)
    finale = undefined
    preview = { row: 0, next: 0, covered }
    finder.scrollTop = 0
    onScroll()
    keepDrawing(0)
  }

  function stopPreview() {
    if (!preview) return
    preview = undefined
    onPreviewEnd()
  }

  function stepPreview(now: number) {
    if (!preview || now < preview.next) return
    const last = sky.figures[0].path.length
    if (preview.row === last) return stopPreview()
    const row = preview.row + 1
    preview = {
      ...preview,
      row,
      next: now + (row === last ? PREVIEW_FINALE : PREVIEW_STEP),
    }
    finder.scrollTop = row * ROW
    onScroll()
  }

  function onResize() {
    ratio = Math.min(2, devicePixelRatio)
    width = canvas.clientWidth
    height = canvas.clientHeight
    canvas.width = width * ratio
    canvas.height = height * ratio
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    draw(performance.now())
  }

  function onRestore() {
    restore()
    keepDrawing(0)
  }

  function onScroll() {
    const next = Math.round(finder.scrollTop / ROW)
    if (next === row) return
    row = next
    if (row !== preview?.row) stopPreview()
    const star = rows[row]
    if (star !== undefined) find(star, performance.now())
    keepDrawing(0)
  }

  function find(star: number, now: number) {
    const { position, text } = stars[star]
    const drawing = drawings.find(({ path }) => path.includes(star))
    const isFirst = drawing?.path[0] === star
    for (const other of drawings)
      if (other === drawing ? isDone(other) && isFirst : !isDone(other))
        clear(other)
    const wasDone = drawing && isDone(drawing)
    if (drawing) visit(drawing, star, now)

    foundAt = now
    context.font = `600 ${getComputedStyle(track).fontSize} ${fontFamily}`
    label.width = context.measureText(text).width
    const target = drawing ? getMiddle([position, drawing.middle]) : position
    const isFar = getAngle(camera.look, target) > (25 * Math.PI) / 180
    fly(aim(target, drawing ? 43 : 34), isFar ? 1500 : 620, now)
    keepDrawing(PULSE_SETTLE * 3)

    finale = undefined
    if (drawing && isDone(drawing) && !wasDone) {
      const look = normalize(combine(drawing.middle, 0.88, position, 0.12))
      finale = { start: now + 900, to: aim(look, 64) }
    }
    if (!wasDone) fadeLines(0, now)
    if (!preview) onFind(isFirst)
  }

  function aim(target: Vector, fov: number): Camera {
    if (!preview) return { look: target, fov }
    const free = height - NAV_HEIGHT - preview.covered
    const wanted = Math.min(width, height) * 0.6
    const fit = Math.max(0.45, Math.min(1, free / wanted))
    const scale = getScale(fov) * fit
    const lift = (preview.covered - NAV_HEIGHT) / 2
    const angle = 2 * Math.atan(lift / scale)
    const { up } = getAxes(target)
    return {
      look: combine(target, Math.cos(angle), up, -Math.sin(angle)),
      fov: (Math.atan(Math.tan((fov * Math.PI) / 720) / fit) * 720) / Math.PI,
    }
  }

  function visit(drawing: Drawing, star: number, now: number) {
    const { path, visited, edges, closing } = drawing
    if (visited.has(star)) return
    visited.add(star)
    const at = path.indexOf(star)
    for (const near of [path[at - 1], path[at + 1]])
      if (visited.has(near))
        edges.push({ from: near, to: star, start: now + 120 })
    if (!isDone(drawing)) return
    for (const [from, to] of closing)
      edges.push({ from, to, start: now + 1020 })
  }

  function fly(to: Camera, ms: number, now: number, isManual = false) {
    flight = {
      from: camera,
      to: { look: keepOffPole(to.look), fov: to.fov },
      start: now,
      ms: reducedMotion.matches ? 0 : ms,
      isManual,
    }
    keepDrawing(ms)
  }

  function fadeLines(to: number, now: number) {
    fade = { from: getFade(now), to, start: now }
    keepDrawing(FADE_SETTLE * 6)
  }

  function getFade(now: number) {
    return (
      fade.to +
      (fade.from - fade.to) * Math.exp((fade.start - now) / FADE_SETTLE)
    )
  }

  function keepDrawing(ms: number) {
    movesUntil = Math.max(movesUntil, performance.now() + ms)
    request ||= requestAnimationFrame(onFrame)
  }

  function onFrame(now: number) {
    request = 0
    if (finale && now >= finale.start) {
      if (!flight?.isManual) fly(finale.to, 2600, now)
      fadeLines(1, now)
      finale = undefined
    }
    stepPreview(now)
    draw(now)
    const isDrifting =
      !flight && !reducedMotion.matches && now < opening + DRIFT_SETTLE * 3
    if (isDrifting || preview || now < movesUntil)
      request ||= requestAnimationFrame(onFrame)
  }

  function onWheel(event: WheelEvent) {
    event.preventDefault()
    const pixels = event.deltaY * (event.deltaMode ? 16 : 1)
    const amount = pixels * (event.ctrlKey ? 0.01 : 0.0015)
    const ratio = Math.exp(Math.max(-0.25, Math.min(0.25, amount)))
    move({ x: event.offsetX, y: event.offsetY, ratio, ms: 160 })
  }

  function onPointerDown(event: PointerEvent) {
    if (event.button || event.ctrlKey) return
    canvas.setPointerCapture(event.pointerId)
    pointers.set(event.pointerId, event)
  }

  function onPointerMove(event: PointerEvent) {
    if (!pointers.has(event.pointerId)) return
    const before = getGrip()
    pointers.set(event.pointerId, event)
    const { x, y, spread } = getGrip()
    move({
      x,
      y,
      dx: x - before.x,
      dy: y - before.y,
      ratio: before.spread / spread || 1,
      ms: 0,
    })
  }

  function onPointerEnd(event: PointerEvent) {
    pointers.delete(event.pointerId)
  }

  function getGrip() {
    const held = [...pointers.values()]
    const x = held.reduce((sum, { offsetX }) => sum + offsetX, 0) / held.length
    const y = held.reduce((sum, { offsetY }) => sum + offsetY, 0) / held.length
    const spread = Math.hypot(held[0].offsetX - x, held[0].offsetY - y)
    return { x, y, spread }
  }

  function move({ x = 0, y = 0, dx = 0, dy = 0, ratio = 1, ms = 0 }) {
    stopPreview()
    const base = flight?.isManual ? flight.to : camera
    const fov = Math.max(MIN_FOV, Math.min(MAX_FOV, base.fov * ratio))
    const scale = getScale(fov)
    const kept = 1 - scale / getScale(base.fov)
    const { right, up } = getAxes(base.look)
    const byX = (-2 * (dx + (x - width / 2) * kept)) / scale
    const byY = (2 * (dy + (y - height / 2) * kept)) / scale
    const look = normalize(
      combine(base.look, 1, combine(right, byX, up, byY), 1),
    )
    fly({ look, fov }, ms, performance.now(), true)
  }

  function getView(): View {
    const { look, fov } = camera
    return { ...getAxes(look), look, fov, scale: getScale(fov) }
  }

  function getScale(fov: number) {
    return Math.min(width, height) / 2 / Math.tan((fov * Math.PI) / 720)
  }

  function moveCamera(now: number) {
    if (!flight) {
      if (reducedMotion.matches) return
      const turned = 1 - Math.exp((opening - now) / DRIFT_SETTLE)
      camera = { look: toVector(96 + 45 * turned, 8 + 14 * turned), fov: 88 }
      return
    }
    const { from, to, start, ms, isManual } = flight
    const t = ms ? Math.max(0, Math.min(1, (now - start) / ms)) : 1
    const eased = isManual ? t * (2 - t) : ease(t)
    const degrees = (getAngle(from.look, to.look) * 180) / Math.PI
    const lift = isManual ? 0 : Math.min(24, degrees * 0.3)
    camera = {
      look: slerp(from.look, to.look, eased),
      fov:
        from.fov +
        (to.fov - from.fov) * eased +
        Math.sin(eased * Math.PI) * lift,
    }
  }

  function project(position: Vector) {
    const depth = dot(position, view.look)
    if (depth < -0.35) return false
    const k = view.scale / (1 + depth)
    point.x = width / 2 + dot(position, view.right) * k
    point.y = height / 2 - dot(position, view.up) * k
    return true
  }

  function isOnScreen() {
    const { x, y } = point
    return x > 0 && y > 0 && x < width && y < height
  }

  function draw(now: number) {
    moveCamera(now)
    view = getView()
    drawPoints(view, ratio)
    // Blink scrolls to a match after a frame's scroll events, so the new row stays clipped until the label moves.
    // Safari must not clip it, because its find indicator is a picture of the row.
    if (isBlink)
      track.style.clipPath = `inset(${row * ROW}px 0 calc(100% - ${(row + 1) * ROW}px))`
    if (row === 0 && !hasDrawn) return
    hasDrawn = true
    context.clearRect(0, 0, width, height)
    context.globalCompositeOperation = "lighter"
    drawLines(getFade(now))
    drawEdges(now)
    context.globalCompositeOperation = "source-over"
    drawFound(now)
    drawLabels()
  }

  function drawLines(alpha: number) {
    if (alpha < 0.01) return
    context.globalAlpha = 0.42 * alpha
    context.strokeStyle = "#7f95d6"
    context.lineWidth = 1
    context.beginPath()
    for (const line of lines) {
      let isDown = false
      for (const position of line) {
        const isInFront = project(position)
        if (isInFront && isDown) context.lineTo(point.x, point.y)
        else if (isInFront) context.moveTo(point.x, point.y)
        isDown = isInFront
      }
    }
    context.stroke()
  }

  function drawEdges(now: number) {
    context.lineCap = "round"
    context.strokeStyle = YELLOW
    for (const { from, to, start } of drawings.flatMap(({ edges }) => edges)) {
      const drawn = reducedMotion.matches ? 1 : ease((now - start) / 480)
      const a = stars[from].position
      if (!drawn || !project(a)) continue
      context.beginPath()
      context.moveTo(point.x, point.y)
      if (!project(slerp(a, stars[to].position, drawn))) continue
      context.lineTo(point.x, point.y)
      context.globalAlpha = 0.16
      context.lineWidth = 9
      context.stroke()
      context.globalAlpha = 1
      context.lineWidth = 2.6
      context.stroke()
    }
  }

  function drawLabels() {
    context.font = `500 14px ${fontFamily}`
    context.fillStyle = "#b9c3dc"
    context.globalAlpha = 0.9
    const taken = rows[row] === undefined ? [] : [label]
    for (const star of drawings.flatMap(({ visited }) => [...visited])) {
      const { position, text } = stars[star]
      if (star === rows[row] || !project(position)) continue
      const [name] = text.split("  ")
      const [dx, dy] = labelOffsets[name] ?? [12, 20]
      const box = {
        left: point.x + dx,
        top: point.y + dy - ROW / 2 - 5,
        width: context.measureText(name).width,
      }
      const isCovered = taken.some(
        ({ left, top, width }) =>
          box.left < left + width &&
          left < box.left + box.width &&
          Math.abs(box.top - top) < 18,
      )
      if (isCovered) continue
      taken.push(box)
      context.fillText(name, point.x + dx, point.y + dy)
    }
  }

  function drawFound(now: number) {
    const star = rows[row]
    if (star === undefined) return
    const isInFront = project(stars[star].position)
    // Find doesn't scroll to a match it's already on, so a blank row makes it come back here.
    if (flight?.isManual && !(isInFront && isOnScreen())) finder.scrollTop = 0
    frame.style.opacity = isInFront ? "1" : "0"
    if (!isInFront) return
    const { x, y } = point
    const settled = Math.exp((foundAt - now) / PULSE_SETTLE)
    const pulse = reducedMotion.matches ? 0 : Math.sin(now / 260) * settled
    context.globalAlpha = 1
    context.strokeStyle = YELLOW
    context.lineWidth = 2
    context.beginPath()
    context.arc(x, y, 15 + pulse, 0, Math.PI * 2)
    context.stroke()
    const reach = LABEL_GAP + label.width + EDGE_MARGIN
    const past = Math.max(0, Math.min(reach, x + reach - width))
    label.left = x + LABEL_GAP - past
    const shift = Math.min(34, past)
    label.top = y - ROW / 2 + (y < height / 2 ? -shift : shift)
    frame.style.transform = `translate(${label.left}px, ${label.top}px)`
  }
}

function preventDefault(event: Event) {
  event.preventDefault()
}

function clear(drawing: Drawing) {
  drawing.visited.clear()
  drawing.edges = []
}

function isDone({ path, visited }: Drawing) {
  return visited.size === path.length
}

function getAxes(look: Vector) {
  const right = normalize(cross(look, NORTH))
  return { right, up: cross(right, look) }
}

function keepOffPole([x, y, z]: Vector): Vector {
  if (Math.abs(z) <= MAX_HEIGHT) return [x, y, z]
  const shrink = Math.sqrt(1 - MAX_HEIGHT ** 2) / Math.hypot(x, y)
  return [x * shrink, y * shrink, Math.sign(z) * MAX_HEIGHT]
}

function ease(t: number) {
  const k = Math.max(0, Math.min(1, t))
  return k * k * k * (k * (6 * k - 15) + 10)
}
