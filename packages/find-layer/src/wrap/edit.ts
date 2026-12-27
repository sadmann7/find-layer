const MEDIA = "img,iframe,video,audio"

// Media can start to download as soon as it's in the page's document, so it's
// made lazy in one that loads nothing.
export function withLazyMedia(node: Node, isDeep = true) {
  const el = node as Element
  if (!el.matches?.(MEDIA) && !(isDeep && el.querySelector?.(MEDIA)))
    return node
  const inert = node.ownerDocument!.createElement("template").content
  inert.append(inert.ownerDocument.importNode(node, isDeep))
  for (const media of inert.querySelectorAll(MEDIA))
    media.setAttribute("loading", "lazy")
  return node.nodeType === 11 ? inert : inert.firstChild!
}

// Compares from the end, where a reply grows. Copying all of it to compare its
// media would fill Firefox's memory.
function isSame(a: Node, b: Node): boolean {
  if (a.isEqualNode(b)) return true
  if (a.nodeType !== 1 || a.childNodes.length !== b.childNodes.length)
    return false
  let next = b.lastChild
  for (let node = a.lastChild; node; node = node.previousSibling) {
    if (!isSame(node, next!)) return false
    next = next!.previousSibling
  }
  const lazy = withLazyMedia(b, false)
  return a.cloneNode(false).isEqualNode(lazy === b ? b.cloneNode(false) : lazy)
}

// Only the letters that changed are replaced, so a match elsewhere in the text
// keeps its range while a reply grows.
function editText(node: Text, next: string) {
  const old = node.data
  if (old === next) return
  const max = Math.min(old.length, next.length)
  let start = 0
  while (start < max && old[start] === next[start]) start++
  let end = 0
  while (
    end < max - start &&
    old[old.length - 1 - end] === next[next.length - 1 - end]
  )
    end++
  node.replaceData(
    start,
    old.length - start - end,
    next.slice(start, next.length - end),
  )
}

function editAttributes(el: Element, next: Element) {
  for (const { name } of Array.from(el.attributes))
    if (!next.hasAttribute(name)) el.removeAttribute(name)
  for (const { name, value } of next.attributes)
    if (el.getAttribute(name) !== value) el.setAttribute(name, value)
}

// Nodes in use on the page have to be copied before they're inserted. Copying the
// ones that didn't change too would fill Firefox's memory while a reply streams.
export function editChildren(
  parent: Node,
  next: Iterable<Node>,
  isInUse: boolean,
) {
  const old = Array.from(parent.childNodes)
  const fresh = Array.from(next)
  let start = 0
  while (
    start < old.length &&
    start < fresh.length &&
    isSame(old[start], fresh[start])
  )
    start++
  let oldEnd = old.length
  let end = fresh.length
  while (
    oldEnd > start &&
    end > start &&
    isSame(old[oldEnd - 1], fresh[end - 1])
  ) {
    oldEnd--
    end--
  }
  const after = old[oldEnd] ?? null
  const take = (node: Node) =>
    isInUse ? parent.ownerDocument!.importNode(withLazyMedia(node), true) : node
  for (let i = start; i < Math.max(oldEnd, end); i++) {
    const was = i < oldEnd ? old[i] : undefined
    const now = i < end ? fresh[i] : undefined
    if (!was) parent.insertBefore(take(now!), after)
    else if (!now) parent.removeChild(was)
    else if (was.nodeName !== now.nodeName) parent.replaceChild(take(now), was)
    else if (was.nodeType === 3) editText(was as Text, (now as Text).data)
    else if (was.nodeType === 1) {
      editAttributes(was as Element, withLazyMedia(now, false) as Element)
      editChildren(was, now.childNodes, isInUse)
    }
  }
}
