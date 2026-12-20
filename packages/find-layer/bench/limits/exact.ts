// Photographs the find bar for each query, to compare counts between variants.
// Usage: xvfb-run -a node bench/limits/exact.ts <out dir> <label=query>... -- <find query>...
import { mkdirSync, unlinkSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { join } from "node:path"
import { capture, launch, serve, sleep, x } from "../lib.ts"

const args = process.argv.slice(2)
const split = args.indexOf("--")
const [dir, ...cases] = args.slice(0, split)
const queries = args.slice(split + 1)
mkdirSync(dir, { recursive: true })
const { server, base } = await serve(join(import.meta.dirname, ".."))
for (const c of cases) {
  const at = c.indexOf("=")
  const label = c.slice(0, at)
  const { browser, page } = await launch("chromium")
  await page.goto(`${base}limits/first.html?${c.slice(at + 1)}`)
  await page.waitForFunction(() => document.documentElement.dataset.ready)
  x("move:300,420", "key:ctrl+f", "sleep:400")
  const shots: string[] = []
  for (const [i, q] of queries.entries()) {
    x("key:ctrl+a", "key:BackSpace", "sleep:200")
    if (/^[\x20-\x7e]+$/.test(q))
      x(
        ...q
          .split("")
          .map((ch) =>
            ch === " "
              ? "key:space"
              : ch === "'"
                ? "key:apostrophe"
                : /[0-9]/.test(ch)
                  ? "key:" + ch
                  : "type:" + ch,
          ),
      )
    else {
      execFileSync("xclip", ["-selection", "clipboard"], { input: q })
      x("key:ctrl+v")
    }
    await sleep(1300)
    const shot = join(dir, `${label}-${i}.png`)
    capture(shot)
    shots.push(shot)
  }
  execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-y",
    ...shots.flatMap((s) => ["-i", s]),
    "-filter_complex",
    shots.map((_, i) => `[${i}]crop=360:50:990:80[c${i}]`).join(";") +
      ";" +
      shots.map((_, i) => `[c${i}]`).join("") +
      `vstack=inputs=${shots.length}`,
    join(dir, `${label}.png`),
  ])
  for (const s of shots) unlinkSync(s)
  await browser.close()
}
server.close()
