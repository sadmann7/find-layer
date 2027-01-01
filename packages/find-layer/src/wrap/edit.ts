const MEDIA = "img,iframe,video,audio"

// Media can start to download as soon as it's in the page's document, so it's
// made lazy in one that loads nothing.
export function withLazyMedia(node: Node) {
  const el = node as Element
  if (!el.matches?.(MEDIA) && !el.querySelector?.(MEDIA)) return node
  const inert = node.ownerDocument!.createElement("template").content
  inert.append(inert.ownerDocument.importNode(node, true))
  for (const media of inert.querySelectorAll(MEDIA))
    media.setAttribute("loading", "lazy")
  return node.nodeType === 11 ? inert : inert.firstChild!
}

function attributesOf(el: Element) {
  const all = new Map(Array.from(el.attributes, (a) => [a.name, a.value]))
  if (el.matches(MEDIA)) all.set("loading", "lazy")
  return all
}

// A custom element given no content can write its own once it's on the page.
function isBare(node: Node) {
  return (
    node.nodeType === 1 &&
    node.nodeName.includes("-") &&
    !(node as Element).firstElementChild &&
    !node.textContent!.trim()
  )
}

const madeBare = new WeakSet<Node>()

// A custom element can write its text from its attributes.
export function sourceOf(node: Node) {
  const text = node.textContent!
  if (text.trim()) return text
  const inside = (node as Element).querySelectorAll?.("*") ?? []
  const bare = [node, ...inside].filter(isBare) as Element[]
  return text + bare.flatMap((el) => [el.nodeName, ...attributesOf(el)])
}

// Compares from the end, where a reply grows. A copy of a node could download its
// media again, and copies of a long reply fill Firefox's memory.
function isSame(a: Node, b: Node): boolean {
  if (a.isEqualNode(b)) return true
  if (a.nodeType !== 1 || b.nodeType !== 1) return false
  if (!madeBare.has(a) || !isBare(b)) {
    if (a.childNodes.length !== b.childNodes.length) return false
    let other = b.lastChild
    for (let node = a.lastChild; node; node = node.previousSibling) {
      if (!isSame(node, other!)) return false
      other = other!.previousSibling
    }
  }
  const el = a as Element
  const next = attributesOf(b as Element)
  return (
    a.nodeName === b.nodeName &&
    el.attributes.length === next.size &&
    Array.from(next).every(([name, value]) => el.getAttribute(name) === value)
  )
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

function editAttributes(el: Element, next: Map<string, string>) {
  for (const { name } of Array.from(el.attributes))
    if (!next.has(name)) el.removeAttribute(name)
  for (const [name, value] of next)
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
  let after: Node | null = old[oldEnd] ?? null
  const take = (node: Node) =>
    isInUse ? parent.ownerDocument!.importNode(withLazyMedia(node), true) : node
  // Find goes on from where its removed match was, so the text that replaces the
  // match has to end up after that point. Last to first keeps it there.
  for (let i = Math.max(oldEnd, end) - 1; i >= start; i--) {
    const was = i < oldEnd ? old[i] : undefined
    const now = i < end ? fresh[i] : undefined
    if (!was) after = parent.insertBefore(take(now!), after)
    else if (!now) parent.removeChild(was)
    else if (
      was.nodeName !== now.nodeName ||
      ((madeBare.has(was) || isBare(now)) &&
        !((was as Element).shadowRoot && isBare(was)))
    ) {
      const made = take(now)
      if (isBare(now)) madeBare.add(made)
      parent.replaceChild(made, was)
    } else if (was.nodeType === 3) editText(was as Text, (now as Text).data)
    else if (was.nodeType === 1) {
      madeBare.delete(was)
      editAttributes(was as Element, attributesOf(now as Element))
      editChildren(was, now.childNodes, isInUse)
    }
  }
}
