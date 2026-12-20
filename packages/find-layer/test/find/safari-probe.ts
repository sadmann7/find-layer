import { execFileSync } from "node:child_process"
import http from "node:http"
import type { AddressInfo } from "node:net"

const words =
  "the and pricing same keeps who in to before scroll thing order about week friday".split(
    " ",
  )
const text = (i: number, k: number) =>
  Array.from({ length: 14 }, (_, j) => words[(i * 7 + j * k) % 15]).join(" ")

function page(q: URLSearchParams) {
  const n = Number(q.get("n"))
  const kind = q.get("kind")
  const size = Number(q.get("size") ?? 100)
  let html = `<!doctype html><meta charset=utf-8><title>p</title><style>${q.has("nowrap") ? "[hidden] *{text-wrap:nowrap!important}" : ""}</style><body>`
  for (let b = 0; b < n; b += size) {
    html += kind === "hidden" ? '<div hidden="until-found">' : "<div>"
    for (let i = b; i < Math.min(n, b + size); i++) {
      const word = i === Math.floor(n * 0.877) ? " zebracrossing " : " "
      html += q.has("flat")
        ? `<span>${text(i, 1)}${word}${text(i, 2)} ${text(i, 3)}</span>\n`
        : `<div><p>${text(i, 1)}${word}</p><ul><li>${text(i, 2)}</li><li>${text(i, 3)}</li></ul></div>`
    }
    html += "</div>"
  }
  return `${html}<script>let last=Date.now(),gap=0;setInterval(()=>{const now=Date.now();gap=Math.max(gap,now-last);last=now;fetch("/poll?id=${q.get("id")}&gap="+gap+"&y="+Math.round(scrollY))},200)</script>`
}

const polls = new Map<string, { at: number; gap: number; y: number }>()
const server = http
  .createServer((req, res) => {
    const url = new URL(req.url!, "http://x")
    if (url.pathname === "/poll") {
      polls.set(url.searchParams.get("id")!, {
        at: Date.now(),
        gap: Number(url.searchParams.get("gap")),
        y: Number(url.searchParams.get("y")),
      })
      return res.end()
    }
    res.setHeader("content-type", "text/html")
    res.end(url.pathname === "/" ? page(url.searchParams) : "")
  })
  .listen(0, "127.0.0.1")
await new Promise((done) => server.once("listening", done))
const { port } = server.address() as AddressInfo

let id = 0
for (const spec of process.argv.slice(2)) {
  id++
  const started = Date.now()
  execFileSync("open", [
    "-a",
    "Safari",
    `http://127.0.0.1:${port}/?id=${id}&${spec}#:~:text=zebracrossing`,
  ])
  let result = "no scroll in 120 s"
  while (Date.now() - started < 120_000) {
    await new Promise((done) => setTimeout(done, 200))
    const poll = polls.get(String(id))
    if (!poll?.y) continue
    result = `scrolled to ${poll.y} after ${poll.at - started} ms, longest pause ${poll.gap} ms`
    break
  }
  const poll = polls.get(String(id))
  console.log(`probe ${spec}: ${result}; last poll ${JSON.stringify(poll)}`)
  try {
    execFileSync("pkill", ["-9", "-f", "Safari|WebContent"])
  } catch {}
  await new Promise((done) => setTimeout(done, 4000))
}
process.exit()
