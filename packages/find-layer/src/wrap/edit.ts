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

// The next nodes may be in use on the page, so only copies are inserted. Copying
// nodes that didn't change fills Firefox's memory while a reply streams.
export function editChildren(parent: Node, next: Iterable<Node>) {
  const old = Array.from(parent.childNodes)
  const fresh = Array.from(next)
  let start = 0
  while (
    start < old.length &&
    start < fresh.length &&
    old[start].isEqualNode(fresh[start])
  )
    start++
  let oldEnd = old.length
  let end = fresh.length
  while (
    oldEnd > start &&
    end > start &&
    old[oldEnd - 1].isEqualNode(fresh[end - 1])
  ) {
    oldEnd--
    end--
  }
  const after = old[oldEnd] ?? null
  const copy = (node: Node) => parent.ownerDocument!.importNode(node, true)
  for (let i = start; i < Math.max(oldEnd, end); i++) {
    const was = i < oldEnd ? old[i] : undefined
    const now = i < end ? fresh[i] : undefined
    if (!was) parent.insertBefore(copy(now!), after)
    else if (!now) parent.removeChild(was)
    else if (was.nodeName !== now.nodeName) parent.replaceChild(copy(now), was)
    else if (was.nodeType === 3) editText(was as Text, (now as Text).data)
    else if (was.nodeType === 1) {
      editAttributes(was as Element, now as Element)
      editChildren(was, now.childNodes)
    }
  }
}
