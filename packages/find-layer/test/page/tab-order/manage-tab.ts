// Prototype: moves Tab between a row's controls and the links in its text, in
// the order the row's `aria-owns` gives. Not part of the package.
const TABBABLE =
  "a[href],area[href],button,input,select,textarea,summary,iframe,audio[controls],video[controls],[contenteditable],[tabindex]"

function tabbable(el: HTMLElement) {
  return (
    el.tabIndex >= 0 &&
    !el.matches(":disabled,[inert] *") &&
    el.checkVisibility({ visibilityProperty: true })
  )
}

function within(root: ParentNode, selector: string) {
  return Array.from(root.querySelectorAll<HTMLElement>(selector))
}

export function manageTab(container: HTMLElement, layer: HTMLElement) {
  const doc = container.ownerDocument
  const win = doc.defaultView!
  let entering = 0

  function readOrder() {
    return within(container, `${TABBABLE},[aria-owns]`).flatMap((el) => {
      if (layer.contains(el)) return []
      const text = doc.getElementById(el.getAttribute("aria-owns") ?? "")
      if (text && layer.contains(text))
        return within(text, TABBABLE).filter(tabbable)
      return el.matches(TABBABLE) && tabbable(el) ? [el] : []
    })
  }

  // The browser goes on from the focused element, so a stand-in at the edge
  // lets it find what comes before or after the chat.
  function leave(step: number) {
    const edge = doc.createElement("span")
    edge.tabIndex = -1
    if (step > 0) container.append(edge)
    else container.prepend(edge)
    edge.focus({ preventScroll: true })
    setTimeout(() => edge.remove())
  }

  function onKeyDown(event: KeyboardEvent) {
    entering = 0
    if (event.key !== "Tab" || event.defaultPrevented) return
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const step = event.shiftKey ? -1 : 1
    const from = doc.activeElement as HTMLElement
    if (!container.contains(from)) {
      if (from !== doc.body) entering = step
      return
    }
    const order = readOrder()
    const at = order.indexOf(from)
    if (at < 0) return
    const next = order[at + step]
    if (!next) return leave(step)
    event.preventDefault()
    next.focus()
  }

  function onFocusIn() {
    const step = entering
    entering = 0
    if (step)
      readOrder()
        .at(step > 0 ? 0 : -1)
        ?.focus()
  }

  win.addEventListener("keydown", onKeyDown)
  container.addEventListener("focusin", onFocusIn)
  return () => {
    win.removeEventListener("keydown", onKeyDown)
    container.removeEventListener("focusin", onFocusIn)
  }
}
