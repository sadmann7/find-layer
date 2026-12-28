// Shared harness: a static server for the benchmark fixtures, a headed browser under
// Xvfb, real keys through XTEST (xkeys.py) and full-screen captures through
// ffmpeg's x11grab, so the browser's own find bar shows up in the evidence.
import { chromium, firefox } from "playwright"
import { execFileSync } from "node:child_process"
import http from "node:http"
import fs from "node:fs"
import path from "node:path"

const here = import.meta.dirname
const fixtures = path.join(here, "fixtures")

const types: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
}

export function serve(root = fixtures) {
  return new Promise<{ server: http.Server; base: string }>((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url!, "http://x")
      const file = path.join(root, decodeURIComponent(url.pathname))
      if (
        !file.startsWith(root) ||
        !fs.existsSync(file) ||
        fs.statSync(file).isDirectory()
      ) {
        res.writeHead(404).end()
        return
      }
      res.writeHead(200, {
        "content-type": types[path.extname(file)] || "application/octet-stream",
        "cache-control": "no-store",
      })
      fs.createReadStream(file).pipe(res)
    })
    server.listen(0, "127.0.0.1", () =>
      resolve({
        server,
        base: `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}/`,
      }),
    )
  })
}

export function x(...actions: string[]) {
  return execFileSync(
    "python3",
    [path.join(here, "xkeys.py"), process.env.DISPLAY!, ...actions],
    { timeout: 20000 },
  )
    .toString()
    .trim()
}

export function capture(file: string, { w = 1400, h = 1000 } = {}) {
  execFileSync(
    process.env.FFMPEG || "ffmpeg",
    [
      "-loglevel",
      "error",
      "-y",
      "-f",
      "x11grab",
      "-video_size",
      `${w}x${h}`,
      "-i",
      process.env.DISPLAY!,
      "-frames:v",
      "1",
      file,
    ],
    { timeout: 20000 },
  )
  return file
}

export async function launch(
  name: string,
  { width = 1400, height = 1000, extraArgs = [] as string[] } = {},
) {
  const type = name === "firefox" ? firefox : chromium
  // Firefox reads a bare size as a URL to open, so it keeps its default 1260x900 window.
  const args =
    name === "firefox"
      ? []
      : [
          "--window-position=0,0",
          `--window-size=${width},${height}`,
          ...extraArgs,
        ]
  const browser = await type.launch({ headless: false, args })
  const context = await browser.newContext({ viewport: null })
  const page = await context.newPage()
  return { browser, context, page, version: browser.version() }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// The renderer's resident memory, summed over the browser's processes that
// belong to it, from /proc. Rough, but includes DOM and layout memory.
export function rssOfTree(rootPid: number | undefined) {
  const kids = new Map<number, number[]>()
  for (const pid of fs.readdirSync("/proc").filter((d) => /^\d+$/.test(d))) {
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8")
      const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1])
      if (!kids.has(ppid)) kids.set(ppid, [])
      kids.get(ppid)!.push(Number(pid))
    } catch {}
  }
  const out: { pid: number; rssKB: number; cmd: string }[] = []
  const walk = (pid: number) => {
    try {
      const status = fs.readFileSync(`/proc/${pid}/status`, "utf8")
      const rss = Number(/VmRSS:\s+(\d+)/.exec(status)?.[1] || 0)
      const cmd = fs
        .readFileSync(`/proc/${pid}/cmdline`, "utf8")
        .replace(/\0/g, " ")
      out.push({ pid, rssKB: rss, cmd: cmd.slice(0, 160) })
    } catch {}
    for (const k of kids.get(pid) || []) walk(k)
  }
  if (rootPid !== undefined) walk(rootPid)
  return out
}

// Crops the find bar out of each full-screen capture and stacks them, so one
// image shows the count after every key.
export function stackBars(browserName: string, shots: string[], out: string) {
  const ffmpeg = process.env.FFMPEG || "ffmpeg"
  const crop =
    browserName === "firefox"
      ? "1260:46:0:" + (process.env.FF_BAR_Y || "855")
      : "360:60:990:78"
  const crops = shots.map((s) => {
    const c = s.replace(/\.png$/, "-crop.png")
    execFileSync(ffmpeg, [
      "-loglevel",
      "error",
      "-y",
      "-i",
      s,
      "-vf",
      `crop=${crop}`,
      c,
    ])
    return c
  })
  execFileSync(ffmpeg, [
    "-loglevel",
    "error",
    "-y",
    ...crops.flatMap((c) => ["-i", c]),
    "-filter_complex",
    crops.length > 1 ? `vstack=inputs=${crops.length}` : "null",
    out,
  ])
  for (const c of crops) fs.unlinkSync(c)
  return out
}
