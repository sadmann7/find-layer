// The vue-virtual-scroller chat recipe as the docs print it, in s../docs/VvsChatFirst.vue.
import { createApp, h } from "vue"
import Chat from "../docs/VvsChatFirst.vue"
import { messages, t } from "../ctx"
t.messages = messages
export const mount = (el: HTMLElement) => {
  el.setAttribute("data-root", ""); el.style.width = "900px"
  createApp({ render: () => h(Chat, { messages: messages.map((text, i) => ({ id: "m" + i, text })) }) }).mount(el)
  const tag = () => el.querySelectorAll(".message").forEach((m) => { const id = "m" + m.closest("[data-index]")?.getAttribute("data-index"); if (m.getAttribute("data-id") !== id) m.setAttribute("data-id", id) })
  new MutationObserver(tag).observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-index"] }); tag()
  // The docs' component keeps its list to itself, so the page scrolls away by hand.
  t.scrollTo = (i: number) => { const s = el.querySelector<HTMLElement>(".vue-recycle-scroller")!; s.scrollTop = (i / messages.length) * s.scrollHeight }
}
