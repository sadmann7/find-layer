// Every row rendered, as the reference for counts and order.
import { cells, messages, q, store, t } from "../ctx"
export function mount(el: HTMLElement) {
  const box = document.createElement("div"); box.className = "grid"; box.dataset.root = ""
  box.innerHTML = q.has("chat") ? messages.map((m) => `<div>${m}</div>`).join("") : store.rows.map((r) => `<div data-id="${r.id}">${cells(r).map((c) => `<span>${c}</span>`).join(" | ")}</div>`).join("")
  if (q.has("hidden")) box.style.overflow = "hidden"
  el.append(box)
}
