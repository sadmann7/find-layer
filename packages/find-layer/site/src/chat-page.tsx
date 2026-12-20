// The chat on a page of its own: ?n= messages, ?tall=1 for messages taller than
// the window, ?heights=known to start from real heights, ?plain=1 for text
// without Markdown, ?breaks=0 to leave out its line breaks, ?script= for plain text in one script, ?font=late for a font
// that loads later, ?stream=1 to start a reply at once.
import type { TextLayer } from "find-layer"
import { StrictMode, useCallback, useLayoutEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { Chat, MessageRow, type Message } from "./chat.tsx"
import {
  makeMessages,
  makeScriptMessages,
  reply,
  scriptWords,
  type Script,
} from "./chat-data.ts"

const params = new URLSearchParams(location.search)
const n = Number(params.get("n") ?? 10000)
const isTall = params.get("tall") === "1"
const isKnown = params.get("heights") === "known"
const script = params.get("script") as Script | null
const isPlain = !!script || params.get("plain") === "1"
const word = script ? scriptWords[script] : "mango" + "trio"
const initial = script
  ? makeScriptMessages(n, script)
  : makeMessages(n, word, isTall)
if (params.get("breaks") === "0")
  for (const message of initial.messages)
    message.text = message.text.replace(/\n+/g, " ")
if (params.get("font") === "late")
  document.documentElement.style.setProperty("--chat-font", "Late")
const t0 = performance.now()

let setMessages: (next: (old: Message[]) => Message[]) => void
let messages: Message[] = initial.messages
let layer: TextLayer | undefined
const copied: string[] = []
const reveals: { at: number; row: number | undefined }[] = []
const updates: number[] = []

const sizes = new Map<string, number>()

function estimateKnown(i: number) {
  return sizes.get(messages[i].text) ?? 90
}

function ChatPage() {
  // The virtualizer's own effects run before a parent's ref is set.
  const [scrollElement, setScrollElement] = useState<HTMLElement | null>(null)
  const [current, setCurrent] = useState(initial.messages)
  useLayoutEffect(() => {
    setMessages = setCurrent
  }, [])
  const onReady = useCallback((next: TextLayer) => {
    layer = next
    document.documentElement.dataset.built = String(
      Math.round(performance.now() - t0),
    )
    document.documentElement.dataset.ready = "1"
  }, [])
  return (
    <div
      ref={setScrollElement}
      className="chat"
      id="scroller"
      role="feed"
      aria-label="Chat with Sam"
      tabIndex={0}
    >
      {scrollElement && (
        <Chat
          messages={current}
          scrollElement={scrollElement}
          isPlain={isPlain}
          estimateSize={isKnown ? estimateKnown : undefined}
          onReady={onReady}
          onReveal={(row) => reveals.push({ at: performance.now(), row })}
          onCopy={(message) => copied.push(message.id)}
        />
      )}
    </div>
  )
}

function edit(next: (old: Message[]) => Message[]) {
  flushSync(() => setMessages((old) => (messages = next(old))))
}

const scroller = () => document.getElementById("scroller")!

/** Draws each body once at the current width, to start from real heights. */
function probeSizes() {
  const host = document.createElement("div")
  host.className = "chat"
  host.style.cssText = "width:758px;overflow-y:scroll;height:100px"
  document.body.append(host)
  const root = createRoot(host)
  const bodies = new Map(initial.messages.map((m) => [m.text, m]))
  const kinds = [...bodies.values()]
  flushSync(() =>
    root.render(
      kinds.map((message, k) => (
        <MessageRow
          key={message.id}
          message={message}
          index={k}
          count={n}
          top={0}
          isPlain={isPlain}
        />
      )),
    ),
  )
  for (const row of host.querySelectorAll<HTMLElement>(".message"))
    sizes.set(kinds[Number(row.dataset.index)].text, row.offsetHeight)
  root.unmount()
  host.remove()
}

const frame = () =>
  new Promise<number>((done) =>
    requestAnimationFrame(() => requestAnimationFrame(done)),
  )

function stream(every = 50) {
  const id = "reply-" + messages.length
  const tokens = reply.split(/(?= )/)
  edit((old) => [...old, { id, author: "Sam", text: "" }])
  let said = 0
  return new Promise<void>((done) => {
    const timer = setInterval(() => {
      said++
      const text = tokens.slice(0, said).join("")
      const at = performance.now()
      edit((old) => old.map((m) => (m.id === id ? { ...m, text } : m)))
      updates.push(performance.now() - at)
      if (said < tokens.length) return
      clearInterval(timer)
      done()
    }, every)
  })
}

function say(id: string, text: (old: string) => string) {
  edit((old) =>
    old.map((m) => (m.id === id ? { ...m, text: text(m.text) } : m)),
  )
}

function prepend(count: number) {
  const older = makeMessages(count, "older").messages
  edit((old) => [...older.map((m) => ({ ...m, id: `older-${m.id}` })), ...old])
}

// A local font stands in for a web font, so the page needs no font file.
async function loadFont() {
  const font = new FontFace("Late", 'local("Liberation Mono")')
  document.fonts.add(await font.load())
}

function rangeIn(root: Element, query: string, nth = 0) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode())
    for (
      let k = (node as Text).data.indexOf(query);
      k >= 0;
      k = (node as Text).data.indexOf(query, k + 1)
    ) {
      if (nth-- > 0) continue
      const range = document.createRange()
      range.setStart(node, k)
      range.setEnd(node, k + query.length)
      return range
    }
  return undefined
}

const testPage = {
  n,
  word,
  matches: initial.matches,
  copied,
  reveals,
  updates,
  frame,
  stream,
  edit,
  say,
  prepend,
  loadFont,
  indexOf: (id: string) => messages.findIndex((m) => m.id === id),
  get layer() {
    return layer!
  },
  get messages() {
    return messages
  },
  scroller,
  async resize(width: number) {
    scroller().style.width = width + "px"
    await frame()
  },
  /** The app's own copy of a word in a message, which the highlight must cover. */
  truth(index: number, nth = 0) {
    const row = document.querySelector(`.message[data-index="${index}"]`)
    const range = row && rangeIn(row, word, nth)
    if (!range) return null
    const { x, y, width, height } = range.getBoundingClientRect()
    const view = scroller().getBoundingClientRect()
    return {
      x,
      y,
      width,
      height,
      isInView: y >= view.top && y + height <= view.bottom,
    }
  },
  /** The largest distance between the app's letters and the layer's, over the drawn rows. */
  drift() {
    let max = 0
    let letters = 0
    const worst: string[] = []
    for (const row of document.querySelectorAll<HTMLElement>(".message")) {
      const id = row.querySelector("[aria-owns]")!.getAttribute("aria-owns")!
      const own = document.getElementById(id)
      if (!own || own.hasAttribute("hidden")) continue
      const a = letterBoxes(row.querySelector(".app-text")!)
      const b = letterBoxes(own)
      if (a.length !== b.length)
        return { max: Infinity, letters: -1, worst: [id] }
      letters += a.length
      a.forEach((box, k) => {
        const off = Math.max(Math.abs(box.x - b[k].x), Math.abs(box.y - b[k].y))
        if (off > max) worst.unshift(id)
        max = Math.max(max, off)
      })
    }
    return { max, letters, worst: worst.slice(0, 3) }
  },
}

function letterBoxes(root: Element) {
  const boxes: DOMRect[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  for (let node = walker.nextNode(); node; node = walker.nextNode())
    for (let k = 0; k < (node as Text).length; k++) {
      range.setStart(node, k)
      range.setEnd(node, k + 1)
      boxes.push(range.getBoundingClientRect())
    }
  return boxes
}

declare global {
  interface Window {
    __chat: typeof testPage
  }
}
window.__chat = testPage

if (isKnown) probeSizes()
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ChatPage />
  </StrictMode>,
)
if (params.get("stream") === "1") setTimeout(() => void stream(), 1000)
