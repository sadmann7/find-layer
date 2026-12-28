// Opens the chat in a Chromium no automation is attached to, starts Find as soon
// as the page reports itself, and prints the page's own record from its title.
//
// Usage: DISPLAY=:93 node bench/everyday/real-find.ts <build> <rows> <key|bar> <delay ms> <shot.png>
// GAP sets the pause between Ctrl+F and the first letter, 150 ms by default.
import { execFileSync, spawn } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { chromium } from "playwright"
import { capture, serve, sleep, x } from "../lib.ts"

const [build, rows, via, delay, shot] = process.argv.slice(2)
const { server, base } = await serve(
  path.join(import.meta.dirname, "../tmp/everyday"),
)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "real-find-"))
const url = `${base}${build}/index.html?app=chat&n=${rows}&fl=1&late=1&probe=1`
const chrome = spawn(
  chromium.executablePath(),
  [
    `--user-data-dir=${dir}`,
    "--no-first-run",
    "--no-sandbox",
    "--no-default-browser-check",
    "--window-position=0,0",
    "--window-size=1400,1000",
    url,
  ],
  { stdio: "ignore" },
)

function title() {
  const tree = execFileSync("xwininfo", ["-root", "-tree"], {
    timeout: 5000,
  }).toString()
  return /"(probe [^"]*)/.exec(tree)?.[1]
}

x("move:300,420")
const end = Date.now() + 20000
while (!title() && Date.now() < end) await sleep(20)
const before = title()
await sleep(Number(delay))
if (via === "bar") x("click:500,62", "sleep:60")
x("key:ctrl+f", `sleep:${process.env.GAP ?? 150}`, "type:mango" + "trio")
await sleep(2500)
capture(shot)
console.log(JSON.stringify({ build, rows, via, delay, before, after: title() }))
chrome.kill()
server.close()
await sleep(500)
fs.rmSync(dir, { recursive: true, force: true })
