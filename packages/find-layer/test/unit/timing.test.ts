import { test } from "node:test"
import { engines } from "./engines.ts"

const css = `
#s{position:relative;width:600px;height:300px;overflow:auto;font:13px/1 monospace}
#t{position:relative}
.l{position:absolute;top:0;left:0;right:0;z-index:1;contain:strict;pointer-events:none}
.g{position:absolute;left:0;right:0;contain:size layout paint;white-space:pre}
.g[hidden]{display:block;content-visibility:hidden}
.x{display:block}
.rel .g{position:relative}
.grid{display:grid;grid-template:100%/100%}
.grid .g{position:relative;grid-area:1/1;align-self:start}
.w{position:absolute;top:0;left:0;right:0}
.wh{position:absolute;inset:0}
.ws{position:static}
.wr{position:relative;height:0}
.sticky .g{position:sticky;top:auto}
`
const variants = ["absolute", "negative margin", "in flow", "sentinel first", "sentinel last", "sentinel every 100", "text first", "wrap abs 100", "wrap abs fill 100", "wrap static 100", "wrap relative 100", "wrap abs 30", "grid"]

for (const [name, type] of engines)
  test(name + " layouts", async (t) => {
    const browser = await type.launch()
    t.after(() => browser.close())
    console.log("RESULT browser", browser.version())
    for (const n of [5000, 10000])
      for (const variant of variants) {
        const rounds: Record<string, number>[] = []
        for (let i = 0; i < 3; i++) {
          const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
          await page.setContent(`<style>${css}</style><div id=root></div>`)
          rounds.push(await page.evaluate(async ({ n, variant }) => {
            const frame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r)))
            const S = document.createElement("div"), T = document.createElement("div"), L = document.createElement("div")
            S.id = "s"; T.id = "t"; L.className = "l"
            const H = (k: number) => 20 + ((k * 7) % 13)
            let y = 0
            const out: Record<string, number> = {}
            const now = () => performance.now()
            let t = now()
            const group = (k: number, top: number) => {
              const g = document.createElement("div")
              g.className = "g"
              g.setAttribute("hidden", "until-found")
              g.append("ID-" + k + "\tword" + k)
              g.style.height = H(k) + "px"
              if (variant !== "in flow") g.style.top = top + "px"
              if (variant === "negative margin") g.style.marginBottom = -H(k) + "px"
              return g
            }
            if (variant === "negative margin" || variant === "in flow") L.classList.add("rel")
            if (variant === "grid") L.classList.add("grid")
            const sentinel = () => { const x = document.createElement("div"); x.className = "x"; return x }
            const ruler = L.appendChild(document.createElement("div"))
            ruler.style.position = "absolute"
            if (variant === "sentinel first") L.append(sentinel())
            if (variant === "text first") L.append("x")
            const m = /^wrap (.*) (\d+)$/.exec(variant)
            let box: HTMLElement = L
            const gs: HTMLElement[] = []
            for (let k = 0; k < n; k++) {
              if (m && k % +m[2] === 0) {
                box = L.appendChild(document.createElement("div"))
                box.className = { abs: "w", "abs fill": "wh", static: "ws", relative: "wr" }[m[1]]!
              }
              if (variant === "sentinel every 100" && k % 100 === 0) L.append(sentinel())
              const g = group(k, y)
              gs.push(g)
              box.append(g)
              y += H(k)
            }
            if (variant === "sentinel last") L.append(sentinel())
            L.style.height = T.style.height = y + "px"
            T.append(L); S.append(T); document.getElementById("root")!.append(S)
            const flush = () => { void S.offsetHeight; gs[n - 1].getBoundingClientRect() }
            flush()
            out.mount = now() - t
            await frame(); await frame()
            const off = gs[n - 1].getBoundingClientRect().bottom - L.getBoundingClientRect().top - y
            out.off = off
            t = now()
            for (let i = 0; i < 10; i++) {
              S.scrollTop = (y * i) / 11
              const at = Math.floor((n * i) / 11)
              for (let j = 0; j < 12; j++) {
                const g = gs[at + j]
                g.removeAttribute("hidden")
                const tail = (g.lastChild as Text).splitText(3)
                const b = document.createElement("b")
                b.style.display = "inline-block"
                g.insertBefore(b, tail)
              }
              flush()
              for (let j = 0; j < 12; j++) (gs[at + j].querySelector("b") as HTMLElement).style.marginInlineStart = "50px"
              flush()
              for (let j = 0; j < 12; j++) gs[at + j].setAttribute("hidden", "until-found")
            }
            out.scroll10 = now() - t
            await frame()
            t = now()
            for (let i = 0; i < 3; i++) {
              const g = group(n + i, 100)
              gs[n >> 1].before(g)
              for (let k = n >> 1; k < n; k++) if (variant !== "in flow") gs[k].style.top = parseFloat(gs[k].style.top) + 21 + "px"
              L.style.height = y + 21 * (i + 1) + "px"
              flush()
            }
            out.insert3 = now() - t
            await frame()
            t = now()
            for (let k = 1; k < 200; k++) gs[k].remove()
            flush()
            out.remove200 = now() - t
            await frame(); await frame()
            t = now()
            S.remove()
            void document.body.offsetHeight
            out.close = now() - t
            return out
          }, { n, variant }))
          await page.close()
        }
        const med = (k: string) => rounds.map((r) => r[k]).toSorted((a, b) => a - b)[1].toFixed(0)
        console.log(`RESULT ${n} | ${variant} | ` + Object.keys(rounds[0]).map((k) => `${k} ${med(k)}`).join(" | "))
      }
  })
