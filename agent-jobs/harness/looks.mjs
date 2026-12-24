// looks.mjs <browser> <out> <app?params> ... : screenshots of bare, layer and ghost at four places.
import { diff, open, serve, sleep, start, xvfb } from "./lib.mjs"
import fs from "node:fs"
const [browser, out, ...apps] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true })
await xvfb(); const sv = await serve(); const br = await start(browser)
for (const app of apps) {
  const name = app.replace(/[&=]/g, "-"), modes = (process.env.MODES ?? "bare,layer,ghost").split(",")
  for (const mode of modes) {
    try {
      const s = await open(br, `${sv.base}?app=${app}&mode=${mode}`)
      const el = await s.page.$("#app")
      for (const [i, step] of [["top"], ["mid"], ["right"], ["end"]].entries()) {
        await s.page.evaluate((k) => { const T = window.__t; const wide = [...document.querySelectorAll("#app *")].filter((e) => e.scrollWidth > e.clientWidth + 30 && /auto|scroll|hidden/.test(getComputedStyle(e).overflowX) && e.clientWidth > 600 && !e.closest(".fl-layer")); if (k === "mid") T.scrollTo(1000); if (k === "right") for (const e of wide) e.scrollLeft = getComputedStyle(e).direction === "rtl" ? -400 : 400; if (k === "end") { for (const e of wide) e.scrollLeft = 0; T.scrollTo((T.messages ? 2500 : 5000) - 20) } }, step[0])
        await sleep(700)
        const f = `${out}/${browser}-${name}-${step[0]}-${mode}.png`
        await el.screenshot({ path: f })
        if (mode !== "bare" && modes.includes("bare")) console.log(JSON.stringify({ browser, app, mode, at: step[0], px: diff(f.replace(`-${mode}.png`, "-bare.png"), f, 0), layers: await s.page.evaluate(() => window.__t.layers.map((l) => [l.count, l.element.getBoundingClientRect().width | 0])), problems: i ? undefined : [...new Set(s.problems)] }))
        else if (!i && s.problems.length) console.log(JSON.stringify({ app, mode, problems: [...new Set(s.problems)].slice(0, 4) }))
      }
      await s.close()
    } catch (e) { console.log(JSON.stringify({ browser, app, mode, error: e.message.slice(0, 300) })) }
  }
}
await br.b.close(); sv.close(); process.exit()
