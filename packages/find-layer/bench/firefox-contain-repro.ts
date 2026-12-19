// Firefox: an element with size, layout, paint and style containment whose
// hidden="until-found" is removed after a layout keeps no layout for its
// text (width 0, nothing painted) until something inside it changes.
// Prints each case's text width after the reveal; 0 means not laid out.
// Usage: node bench/firefox-contain-repro.ts.
import { firefox } from "playwright"
const b = await firefox.launch()
const p = await b.newPage({ viewport: { width: 800, height: 600 } })
await p.setContent(
  `<!doctype html><style>.g{position:absolute;left:0;right:0;white-space:pre;height:200px}</style><div id=host style="position:relative;height:4000px"></div>`,
)
const out = await p.evaluate(async () => {
  const frame = () =>
    new Promise<number>((r) =>
      requestAnimationFrame(() => requestAnimationFrame(r)),
    )
  const host = document.getElementById("host")!
  const cases = {
    strict: { contain: "strict" },
    "size layout paint style": { contain: "size layout paint style" },
    "size layout paint": { contain: "size layout paint" },
    "size paint": { contain: "size paint" },
    "size layout style": { contain: "size layout style" },
    "size paint style": { contain: "size paint style" },
    "size style": { contain: "size style" },
    "layout paint style": { contain: "layout paint style" },
  }
  const els: Record<string, HTMLDivElement> = {}
  let top = 0
  for (const [k, o] of Object.entries(cases)) {
    const g = document.createElement("div")
    g.className = "g"
    g.style.contain = o.contain
    g.style.top = top + "px"
    top += 250
    g.setAttribute("hidden", "until-found")
    g.append("alpha\tbeta\ngamma\tdelta")
    host.append(g)
    els[k] = g
  }
  await frame()
  for (const g of Object.values(els)) g.removeAttribute("hidden")
  await frame()
  const res: Record<string, number> = {}
  for (const [k, g] of Object.entries(els)) {
    const r = document.createRange()
    r.selectNodeContents(g.firstChild!)
    res[k] = Math.round(r.getBoundingClientRect().width)
  }
  return res
})
console.log(JSON.stringify(out, null, 1))
await b.close()
