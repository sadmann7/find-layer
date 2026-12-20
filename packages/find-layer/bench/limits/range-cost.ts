// Times single DOM changes while a document holds many live ranges, as it does during Find.
import { chromium, firefox } from "playwright"
for (const type of [chromium, firefox]) {
  const browser = await type.launch()
  for (const ranges of [0, 12500, 100000]) {
    const page = await browser.newPage()
    const cost = await page.evaluate((count) => {
      const list = document.body.appendChild(document.createElement("div"))
      const other = document.body.appendChild(document.createElement("div"))
      const keep: Range[] = []
      for (let g = 0; g < 1000; g++) {
        const el = document.createElement("div")
        el.textContent = Array.from(
          { length: 100 },
          (_, i) => `INV-${g * 100 + i}\tAcme\talpha bravo`,
        ).join("\n")
        list.append(el)
        for (let i = 0; i < count / 1000; i++) {
          const r = new Range()
          r.setStart(el.firstChild!, i * 20)
          r.setEnd(el.firstChild!, i * 20 + 3)
          keep.push(r)
        }
      }
      const el = list.children[500] as HTMLElement
      const N = 20
      const time = (fn: (i: number) => void) => {
        const t = performance.now()
        for (let i = 0; i < N; i++) fn(i)
        return +((performance.now() - t) / N).toFixed(3)
      }
      const out: Record<string, number> = {}
      out.splitText = time(() => (el.lastChild as Text).splitText(20))
      out.insertElement = time((i) =>
        el.insertBefore(document.createElement("b"), el.childNodes[i * 2 + 1]),
      )
      const many = document.createDocumentFragment()
      for (let i = 0; i < 20; i++) many.append(document.createElement("b"))
      out["fragment of 20, each"] = time((i) => i || other.append(many))
      out.removeElement = time(() => el.querySelector("b")!.remove())
      out.normalize = time((i) => i || el.normalize()) * N
      out.styleAttribute = time((i) => (other.style.marginLeft = i + "px"))
      out.hiddenAttribute = time((i) =>
        other.setAttribute("hidden", i % 2 ? "until-found" : ""),
      )
      out.textOfAnother = time(
        (i) => ((other.firstChild as HTMLElement).textContent = "x" + i),
      )
      out.detachedBuild = time(() => {
        const d = document.createElement("div")
        d.append("abcdef")
        ;(d.firstChild as Text).splitText(3)
      })
      const sheet = new CSSStyleSheet()
      sheet.insertRule(".zz{margin-left:0}")
      document.adoptedStyleSheets = [sheet]
      out.stylesheetRule = time(
        (i) =>
          ((sheet.cssRules[0] as CSSStyleRule).style.marginLeft = i + "px"),
      )
      return Object.assign(out, { held: keep.length })
    }, ranges)
    console.log(type.name(), JSON.stringify(cost))
    await page.close()
  }
  await browser.close()
}
