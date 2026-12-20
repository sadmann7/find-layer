// Which ways of hiding the app's own text keep it out of the browser's Find.
//
// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node bench/wrapped/skips.ts <chromium|firefox> <out-dir>
// Each word sits in one element. The capture after each search shows the find bar's count.
import http from "node:http"
import { capture, launch, sleep, stackBars, x } from "../lib.ts"

const [name = "chromium", out = "."] = process.argv.slice(2)
const styles: Record<string, string> = {
  plainword: "",
  visword: `style="visibility:hidden"`,
  inertword: "inert",
  selectword: `style="user-select:none"`,
  ariaword: `aria-hidden="true"`,
  clearword: `style="color:transparent"`,
  opacityword: `style="opacity:0"`,
}
const html = `<!doctype html><meta charset=utf-8><title>skips</title><body style="font:20px sans-serif;padding-top:80px">
${Object.entries(styles)
  .map(([word, attr]) => `<p ${attr}>${word} in a message</p>`)
  .join("")}
<style>p.made::after{content:"madeword in a message"}</style><p class="made"></p>`
const server = http.createServer((_, res) =>
  res.writeHead(200, { "content-type": "text/html" }).end(html),
)
await new Promise<void>((resolve) =>
  server.listen(0, "127.0.0.1", () => resolve()),
)
const { port } = server.address() as import("node:net").AddressInfo
const { browser, page, version } = await launch(name)
await page.goto(`http://127.0.0.1:${port}/`)
await sleep(800)
x("move:300,420", "click:300,700", "key:ctrl+f", "sleep:400")
const shots: string[] = []
for (const word of [...Object.keys(styles), "madeword"]) {
  x("key:ctrl+a", `type:${word}`, "sleep:900")
  shots.push(capture(`${out}/skips-${name}-${word}.png`))
}
stackBars(name, shots, `${out}/skips-${name}.png`)
console.log(name, version, Object.keys(styles).join(" "), "madeword")
await browser.close()
server.close()
