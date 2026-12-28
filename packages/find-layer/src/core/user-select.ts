export const INTERACTIVE =
  "a[href],button,input,textarea,select,summary,label,[contenteditable]:not([contenteditable=false]),[draggable=true],[role=button],[role=link],[role=checkbox],[role=switch],[role=slider]"

export const FIELDS =
  "textarea,input:not([type=checkbox],[type=radio],[type=hidden])"

// Firefox and WebKit can report `auto` where a parent's `none` applies.
export function allowsSelection(el: Element) {
  for (
    let node: Node | null = el;
    node;
    node =
      (node as Element).assignedSlot ??
      node.parentNode ??
      (node as ShadowRoot).host
  ) {
    if (node.nodeType !== 1) continue
    const style = getComputedStyle(node as Element)
    const value = style.userSelect || style.webkitUserSelect
    if (value !== "auto") return value !== "none"
  }
  return true
}

export const CONTENT = `${FIELDS},select,img,video,audio,iframe,object,embed`
