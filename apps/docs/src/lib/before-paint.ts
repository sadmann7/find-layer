import type { ListView } from "@/components/comparison-list"

export const STRIP_CELLS = 100

export interface StripState {
  cells: number
  count: number
  matches: number[]
  view: ListView | null
  isFull: boolean
  isDark: boolean
}

// These run inline from their own source, so they can't use anything outside themselves.
export function markBrowser() {
  const { platform, userAgent, maxTouchPoints } = navigator
  const { dataset } = document.documentElement
  if (/Mac|iPhone|iPad/.test(platform)) dataset.modKey = "cmd"
  if (!("onbeforematch" in HTMLElement.prototype)) dataset.untilFound = "false"
  const touchBrowser = getTouchBrowser()
  if (touchBrowser) dataset.touchBrowser = touchBrowser

  function getTouchBrowser() {
    if (/Twitter for iP(hone|ad)|TwitterAndroid/.test(userAgent)) return "x"
    const isIOS =
      /iPhone|iPad|iPod/.test(userAgent) ||
      (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
    if (isIOS) {
      if (/CriOS\//.test(userAgent)) return "ios-chrome"
      if (/FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|Ddg\//.test(userAgent)) return
      if (/Version\//.test(userAgent) && /Safari\//.test(userAgent))
        return "ios-safari"
      return
    }
    if (!/Android/.test(userAgent)) return
    if (/Firefox\//.test(userAgent)) return "android-firefox"
    if (
      /Chrome\//.test(userAgent) &&
      !/EdgA\/|OPR\/|SamsungBrowser\/|; wv\)/.test(userAgent)
    )
      return "android-chrome"
  }
}

export function holdLoad() {
  if (navigator.vendor !== "Google Inc.") return
  // A frame made before the first paint would delay it.
  requestAnimationFrame(() =>
    setTimeout(() => {
      const isDone =
        document.readyState === "complete" ||
        !document.querySelector("#hold-load")
      if (isDone) return
      const frame = document.createElement("iframe")
      frame.dataset.loadHold = ""
      frame.hidden = true
      document.body.append(frame)
      frame.contentDocument?.open()
      setTimeout(() => frame.remove(), 30_000)
    }),
  )
}

export function paintDemo(
  measure: typeof getGrid,
  draw: typeof drawStrip,
  state: Omit<StripState, "view" | "isFull" | "isDark">,
) {
  const preview = document.querySelector("[data-chat-preview]")
  const strip = document.querySelector<HTMLCanvasElement>("[data-reach-strip]")
  const firstRow = document.querySelector("[data-first-row]")
  if (!preview || !strip || !firstRow) return
  const { top } = preview.getBoundingClientRect()
  const inView = Array.from(preview.querySelectorAll("article")).filter(
    (message) => message.getBoundingClientRect().bottom > top,
  )
  const view = { first: state.count - inView.length, end: state.count }
  firstRow.textContent = (view.first + 1).toLocaleString("en-US")
  draw(strip, measure(strip, state.cells), {
    ...state,
    view,
    isFull: "onbeforematch" in HTMLElement.prototype,
    isDark: document.documentElement.classList.contains("dark"),
  })
}

export function drawStrip(
  element: HTMLCanvasElement,
  { columns, cellWidth, cellHeight }: ReturnType<typeof getGrid>,
  { cells, count, matches, view, isFull, isDark }: StripState,
) {
  const perCell = count / cells
  const context = element.getContext("2d")
  if (!context) return
  const scale = window.devicePixelRatio || 1
  element.width = element.clientWidth * scale
  element.height = element.clientHeight * scale
  context.scale(scale, scale)
  const { color, backgroundColor } = getComputedStyle(element)
  const gap = Math.max(1.5, Math.min(cellWidth, cellHeight) * 0.2)
  const width = cellWidth - gap
  const height = cellHeight - gap
  const x = (cell: number) => (cell % columns) * cellWidth + gap / 2
  const y = (cell: number) => Math.floor(cell / columns) * cellHeight + gap / 2
  const first = view ? Math.floor(view.first / perCell) : -1
  const last = view ? Math.floor((view.end - 1) / perCell) : -1

  context.fillStyle = color
  context.strokeStyle = color
  for (let cell = 0; cell < cells; cell++) {
    const isInView = cell >= first && cell <= last
    // A square holds many rows, so only the share that's drawn is filled.
    const share =
      isFull || !view
        ? 1
        : (Math.min((cell + 1) * perCell, view.end) -
            Math.max(cell * perCell, view.first)) /
          perCell
    if (isInView && share < 1) {
      context.globalAlpha = 0.22
      context.strokeRect(x(cell) + 0.5, y(cell) + 0.5, width - 1, height - 1)
      context.globalAlpha = 1
      context.fillRect(x(cell), y(cell), Math.max(2, width * share), height)
    } else if (isInView || isFull) {
      context.globalAlpha = isInView ? 1 : 0.4
      context.fillRect(x(cell), y(cell), width, height)
    } else {
      context.globalAlpha = 0.22
      context.strokeRect(x(cell) + 0.5, y(cell) + 0.5, width - 1, height - 1)
    }
  }

  context.globalAlpha = 1
  for (const row of matches) {
    const cell = Math.floor(row / perCell)
    const canReach =
      isFull || (view !== null && row >= view.first && row < view.end)
    const box = [x(cell) - 1, y(cell) - 1, width + 2, height + 2] as const
    context.fillStyle = canReach ? "#ffd24c" : backgroundColor
    context.fillRect(...box)
    context.lineWidth = 1.5
    context.strokeStyle = isDark ? "#ffd24c" : "#8a6500"
    context.strokeRect(box[0] + 0.75, box[1] + 0.75, box[2] - 1.5, box[3] - 1.5)
  }
}

export function getGrid(element: HTMLElement, cells: number) {
  const { clientWidth, clientHeight } = element
  const sizes = [1, 2, 4, 5].map((columns) => {
    const cellWidth = clientWidth / columns
    const cellHeight = clientHeight / (cells / columns)
    const stretch = Math.abs(Math.log(cellWidth / cellHeight / 1.2))
    return { columns, cellWidth, cellHeight, stretch }
  })
  return sizes.reduce((best, size) =>
    size.stretch < best.stretch ? size : best,
  )
}
