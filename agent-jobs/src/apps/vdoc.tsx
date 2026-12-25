// The react-virtuoso recipe as the docs print it, in src/docs/virtuoso-chat.tsx.
import { useLayoutEffect, useRef } from "react"
import { render, t } from "../react"
import { messages } from "../ctx"
import { Chat } from "../docs/virtuoso-chat"
t.messages = messages
function App() {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const tag = () => root.current!.querySelectorAll(".message").forEach((el) => { const id = "m" + el.parentElement!.getAttribute("data-item-index"); if (el.getAttribute("data-id") !== id) el.setAttribute("data-id", id) })
    new MutationObserver(tag).observe(root.current!, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-item-index"] }); tag()
    // The docs' component keeps its list handle to itself, so the page scrolls away by hand.
    t.scrollTo = (i: number) => { const el = root.current!.querySelector<HTMLElement>("[data-virtuoso-scroller]")!; el.scrollTop = (i / messages.length) * el.scrollHeight }
  }, [])
  return <div data-root ref={root} style={{ width: 900 }}><Chat messages={messages} /></div>
}
export const mount = (el: HTMLElement) => render(el, <App />)
