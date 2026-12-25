// The vue-virtual-scroller wide table recipe as the docs print it, in src/docs/VvsOrders.vue.
import { createApp, h } from "vue"
import Orders from "../docs/VvsOrders.vue"
import { store, t } from "../ctx"
t.cells = (r: any) => [r.id, r.customer, r.note, r.tag]
export const mount = (el: HTMLElement) => {
  el.setAttribute("data-root", ""); el.style.width = "900px"
  createApp({ render: () => h(Orders, { rows: store.rows }) }).mount(el)
  // The docs' rows carry no ids, so the harness reads each row's id from where it sits.
  t.rowSel = ".vue-recycle-scroller__item-view"
  t.idFor = (e: Element) => { const top = e.getBoundingClientRect().top - el.querySelector(".vue-recycle-scroller__item-wrapper")!.getBoundingClientRect().top; return store.rows[Math.round(top / 40)]?.id ?? null }
}
