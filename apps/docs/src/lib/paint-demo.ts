import type { drawStrip, getGrid, StripState } from "@/lib/draw-strip"

/**
 * Runs inline before the first paint, so it can't use anything outside itself.
 * How many messages fit depends on the window, which the server can't know.
 */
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
