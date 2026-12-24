// Scrolls and jumps the bench page with the real find bar open on a dense
// query, and counts frames that show an uncut cell boundary (a tab inside a
// text node) on screen, which would be a misaligned cell.
//
// Usage:
//   DISPLAY=:93 node align.ts <chromium|firefox> <page?params> [query]
import { serve, launch, x, sleep } from "./lib.ts"
const [
  browserName = "chromium",
  url = "layer.html?n=100000",
  query = "tyrell",
] = process.argv.slice(2)
const { server, base } = await serve()
const { browser, page } = await launch(browserName)
await page.goto(base + url)
await page.waitForSelector('html[data-ready="1"]', { timeout: 600000 })
await sleep(1500)
x(
  "move:300,420",
  "key:ctrl+f",
  "sleep:300",
  "key:ctrl+a",
  "key:BackSpace",
  "sleep:300",
  "type:" + query,
)
await sleep(8000)
const out = await page.evaluate(async () => {
  const s = document.getElementById("scroller")!
  const box = s.getBoundingClientRect()
  const r = document.createRange()
  // A tab inside a text node marks a cell boundary that wasn't cut; on screen it means a misaligned cell.
  const check = () => {
    let bad = 0
    const blocks = Array.from(
      document.querySelectorAll(".fl-group:not(.fl-ruler)"),
    ).flatMap((g) => (g.shadowRoot ? Array.from(g.shadowRoot.children) : g))
    for (const g of blocks) {
      const { top, bottom } = g.getBoundingClientRect()
      if (bottom <= box.top || top >= box.bottom) continue
      for (let n = g.firstChild; n; n = n.nextSibling) {
        if (!(n instanceof Text)) continue
        for (
          let k = n.data.indexOf("\t", 1);
          k > 0;
          k = n.data.indexOf("\t", k + 1)
        ) {
          r.setStart(n, k)
          r.setEnd(n, k + 1)
          const b = r.getBoundingClientRect()
          if (b.bottom > box.top && b.top < box.bottom) bad++
        }
      }
    }
    return bad
  }
  let frames = 0,
    badFrames = 0
  const frame = () => new Promise((res) => requestAnimationFrame(res))
  for (let i = 0; i < 150; i++) {
    s.scrollTop += 80
    await frame()
    frames++
    if (check()) badFrames++
  }
  for (const f of [0.1, 0.9, 0.33, 0.66, 0.5, 0.2, 0.8]) {
    s.scrollTop = s.scrollHeight * f
    await frame()
    frames++
    if (check()) badFrames++
  }
  return { frames, badFrames }
})
console.log(browserName, url, JSON.stringify(out))
await browser.close()
server.close()
