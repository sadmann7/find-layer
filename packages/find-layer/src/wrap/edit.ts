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
  let after = old[oldEnd] ?? null
  const take = (node: Node) =>
    isInUse ? parent.ownerDocument!.importNode(node, true) : node
  const removed = old.slice(Math.max(start, end), oldEnd)
  const hasJoined = (now: Node) =>
    removed.some((node) => {
      const text = node.textContent!.trim()
      return text && now.textContent!.includes(text)
    })
  // Find goes on from where its removed match was, so the text that replaces the
  // match has to end up after that point. Last to first keeps it there.
  for (let i = Math.max(oldEnd, end) - 1; i >= start; i--) {
    const was = i < oldEnd ? old[i] : undefined
    const now = i < end ? fresh[i] : undefined
    if (!was) after = parent.insertBefore(take(now!), after)
    else if (!now) parent.removeChild(was)
    else if (was.nodeName !== now.nodeName || (i === end - 1 && hasJoined(now)))
      parent.replaceChild(take(now), was)
    else if (was.nodeType === 3) editText(was as Text, (now as Text).data)
    else if (was.nodeType === 1) {
      editAttributes(was as Element, now as Element)
      editChildren(was, now.childNodes, isInUse)
    }
  }
}
