// Streams the text of rows the page never loaded into hidden blocks, and times
// the transfer size, main-thread work, memory and Find during and after it.
//
// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node bench/limits/stream.ts <out.json> [rows]
import http from "node:http"
import { createReadStream, existsSync, writeFileSync } from "node:fs"
import { extname, join } from "node:path"
import { brotliCompressSync, constants, gzipSync } from "node:zlib"
import { launch, rssOfTree, sleep, x } from "../lib.ts"
import { makeRows } from "../../site/data.ts"

const out = process.argv[2] ?? "results/limits/stream.json"
const N = Number(process.argv[3] ?? 1000000)
const CHUNK = 10000
const rows = makeRows(N, 0)
const chunks = new Map<string, Buffer>()
const size = { raw: 0, gzip: 0, brotli: 0 }
for (let first = 0; first < N; first += CHUNK) {
  const body = rows
    .slice(first, first + CHUNK)
    .map((r) => `${r.id}\t${r.customer}\t${r.note}`)
    .join("\n")
  const gzip = gzipSync(body)
  size.raw += Buffer.byteLength(body)
  size.gzip += gzip.length
  size.brotli += brotliCompressSync(body, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 5 },
  }).length
  chunks.set(`${first}`, gzip)
}
const root = join(import.meta.dirname, "..")
const server = http.createServer((req, res) => {
  const url = new URL(req.url!, "http://x")
  if (url.pathname === "/rows") {
    res.writeHead(200, {
      "content-type": "text/plain; charset=utf-8",
      "content-encoding": "gzip",
    })
    res.end(chunks.get(url.searchParams.get("from")!))
    return
  }
  const file = join(root, url.pathname)
  if (!file.startsWith(root) || !existsSync(file))
    return void res.writeHead(404).end()
  res.writeHead(200, {
    "content-type": extname(file) === ".js" ? "text/javascript" : "text/html",
  })
  createReadStream(file).pipe(res)
})
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
const port = (server.address() as import("node:net").AddressInfo).port
const memory = () =>
  Math.round(
    Math.max(
      ...rssOfTree(process.pid)
        .filter(
          (p) =>
            /--type=renderer|-isForBrowser|tab/.test(p.cmd) &&
            !/extension/.test(p.cmd),
        )
        .map((p) => p.rssKB),
    ) / 1024,
  )
const mb = (n: number) => +(n / 1e6).toFixed(1)
const results: Record<string, unknown> = {
  rows: N,
  sizeMB: { raw: mb(size.raw), gzip: mb(size.gzip), brotli: mb(size.brotli) },
}
console.log(JSON.stringify(results))

for (const name of (process.env.BROWSERS ?? "chromium,firefox").split(",")) {
  const { browser, page } = await launch(name)
  await page.goto(`http://127.0.0.1:${port}/limits/stream.html?n=${N}`)
  await page.waitForFunction(() => document.documentElement.dataset.ready)
  await sleep(300)
  const empty = memory()
  await page.waitForFunction(() => window.__stream.stats.done, null, {
    timeout: 300000,
  })
  await sleep(500)
  const stats = await page.evaluate(() => {
    const { stats, frames } = window.__stream
    const sorted = [...frames].sort((a, b) => a - b)
    return {
      ...stats,
      seconds: (stats.done - stats.start) / 1000,
      p95Frame: Math.round(sorted[Math.floor(sorted.length * 0.95)]),
      longestFrame: Math.round(sorted.at(-1)!),
    }
  })
  const loaded = memory()
  x("move:300,420", "key:ctrl+f", "sleep:400")
  process.env.XK_DELAY_MS = "0"
  const at = Number(x("type:mangotrio", "stamp")) - 20
  await page.waitForFunction(() => window.__stream.log.length, null, {
    timeout: 120000,
  })
  await sleep(1500)
  const first = await page.evaluate(() => window.__stream.log[0])
  results[name] = {
    ...stats,
    emptyMiB: empty,
    loadedMiB: loaded,
    searchingMiB: memory(),
    firstMatchMs: first.wall - at,
    firstRow: first.first,
  }
  console.log(name, JSON.stringify(results[name]))
  await browser.close()
}
writeFileSync(out, JSON.stringify(results, null, 2))
server.close()
