// One chat in each way to put the links in a message's text in order.
// ?v=bare|owns|manage|flow|rowlinks|rowlinks-owned &n= &trap=1 &overscan=
import { useVirtualizer } from "@tanstack/react-virtual"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import type { TextLayer } from "find-layer"
import { useTanstackTextLayer } from "../../../src/react/index.ts"
import { wrapText } from "../../../src/wrap/index.ts"
import { manageTab } from "./manage-tab.ts"

const params = new URLSearchParams(location.search)
const variant = params.get("v") ?? "bare"
const count = Number(params.get("n") ?? 30)
const isRowLinks = variant.startsWith("rowlinks")
const overscan = params.get("overscan")
document.documentElement.dataset.variant = variant

interface Message {
  id: number
  html: string
}

const link = (id: number, k: number) =>
  `<a href="#m${id}-${k}">link ${id}${"ab"[k]}</a>`

function bodyOf(id: number) {
  if (id % 5 === 3) return `<p>Message ${id} has no links in it.</p>`
  if (id % 5 === 4)
    return `<p>Message ${id} runs ${link(id, 0)}.</p><pre>pnpm --filter find-layer exec node test/find/run.ts --browser firefox --rows 100000 --scenario order,drawn,edges</pre>`
  const second = id % 2 ? ` It also cites ${link(id, 1)} near the end.` : ""
  return `<p>Message ${id} starts here and points to ${link(id, 0)}, then goes on for long enough to wrap onto a second line in the bubble.${second}</p>`
}

const template = document.createElement("template")

function toNode({ id, html }: Message) {
  template.innerHTML = html
  template.content.querySelectorAll("a").forEach((a, k) => {
    if (variant === "flow") a.tabIndex = id * 3 + 2
    if (!isRowLinks) return
    a.tabIndex = -1
    if (variant !== "rowlinks-owned") return
    a.setAttribute("aria-hidden", "true")
    const owner = document.createElement("span")
    owner.setAttribute("aria-owns", `row-link-${id}-${k}`)
    a.before(owner)
  })
  return template.content
}

function toRowHtml({ id, html }: Message) {
  if (!isRowLinks) return html
  let k = 0
  return html.replace(
    /<a href="([^"]+)">([^<]+)<\/a>/g,
    (_, href, text) =>
      `<a class="row-link" id="row-link-${id}-${k++}" href="${href}" aria-label="${text}"><span>${text}</span></a>`,
  )
}

function Chat({ scrollElement }: { scrollElement: HTMLElement }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [messages, setMessages] = useState(() =>
    Array.from({ length: count }, (_, id): Message => ({ id, html: bodyOf(id) })),
  )
  const virtualizer = useVirtualizer({
    count: messages.length,
    getScrollElement: () => scrollElement,
    estimateSize: () => 100,
    overscan: 2,
  })
  const layer = useTanstackTextLayer(virtualizer, {
    containerRef,
    wrap: wrapText,
    ...(overscan === null ? {} : { overscan: Number(overscan) }),
    getText: (i) => toNode(messages[i]),
    getRowClass: (i) => `bubble message-text${i % 3 === 1 ? " mine" : ""}`,
    getRowId: (i) => `text-${messages[i].id}`,
  })
  const last = messages.at(-1)!
  useLayoutEffect(() => {
    layer?.update(last.id)
  }, [layer, last])
  useEffect(() => {
    if (!layer) return
    const stop =
      variant === "manage"
        ? manageTab(containerRef.current!, layer.element)
        : undefined
    window.__tab = {
      layer,
      scrollTo: (i) => virtualizer.scrollToIndex(i, { align: "start" }),
      stream: (html) =>
        setMessages((all) => [
          ...all.slice(0, -1),
          { id: all.length - 1, html },
        ]),
    }
    document.documentElement.dataset.ready = ""
    return stop
  }, [layer, virtualizer])
  const at = (id: number, k: number) =>
    variant === "flow" ? id * 3 + k : undefined

  return (
    <div
      ref={containerRef}
      style={{ position: "relative", height: virtualizer.getTotalSize() }}
    >
      {virtualizer.getVirtualItems().map(({ key, index: i, start }) => (
        <article
          key={key}
          ref={virtualizer.measureElement}
          data-index={i}
          className={i % 3 === 1 ? "message mine" : "message"}
          style={{ top: start }}
          aria-label={`Row ${i}`}
        >
          {variant !== "bare" && <div aria-owns={`text-${i}`} />}
          <div className={i % 3 === 1 ? "bubble mine" : "bubble"}>
            <div
              className="message-text app-text"
              dangerouslySetInnerHTML={{ __html: toRowHtml(messages[i]) }}
            />
          </div>
          <div className="tools">
            <button tabIndex={at(i, 3)}>Copy {i}</button>
            <button tabIndex={at(i, 3)}>Reply {i}</button>
          </div>
        </article>
      ))}
    </div>
  )
}

// Wraps at the first and last stop in DOM order, as dialog libraries do.
function onTrapKeyDown(event: React.KeyboardEvent<HTMLElement>) {
  if (event.key !== "Tab") return
  const stops = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>("a[href],button"),
  ).filter(
    (el) =>
      el.tabIndex >= 0 && el.checkVisibility({ visibilityProperty: true }),
  )
  const [from, to] = event.shiftKey
    ? [stops[0], stops.at(-1)!]
    : [stops.at(-1)!, stops[0]]
  if (document.activeElement !== from) return
  event.preventDefault()
  to.focus()
}

function App() {
  const [scroller, setScroller] = useState<HTMLElement | null>(null)
  const isTrap = params.has("trap")
  return (
    <>
      <div
        role={isTrap ? "dialog" : undefined}
        onKeyDown={isTrap ? onTrapKeyDown : undefined}
      >
        <button>Before</button>
        <div id="scroller" className="chat" ref={setScroller}>
          {scroller && <Chat scrollElement={scroller} />}
        </div>
      </div>
      <button>After</button>
    </>
  )
}

declare global {
  interface Window {
    __tab: {
      layer: TextLayer
      scrollTo: (index: number) => void
      stream: (html: string) => void
    }
  }
}

createRoot(document.getElementById("root")!).render(<App />)
