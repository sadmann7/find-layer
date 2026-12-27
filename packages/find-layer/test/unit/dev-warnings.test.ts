import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { build } from "esbuild"
import { serve } from "../../bench/lib.ts"
import { engines } from "./engines.ts"

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server?.close())

test("the warnings stay out of production bundles", async () => {
  for (const entry of ["index", "wrap/index", "adapters/react", "vue/index"]) {
    for (const mode of ["development", "production"]) {
      const { outputFiles } = await build({
        entryPoints: [path.join(root, `dist/${entry}.js`)],
        bundle: true,
        packages: "external",
        format: "esm",
        minify: true,
        write: false,
        define: { "process.env.NODE_ENV": JSON.stringify(mode) },
      })
      assert.equal(
        /searches old text|MutationObserver\(\w+\);\w+\.observe\(\w+,\{childList:!0,characterData/.test(
          outputFiles[0].text,
        ),
        mode === "development",
        `${entry} in ${mode}`,
      )
    }
  }
})

interface Case {
  isWrapped?: boolean
  isAppText?: boolean
  rowHtml?: string
  change?: "sort" | "edit" | "sort and reset" | "edit and update" | "scroll"
}

const STALE = /searches old text\. Row \d+ is "/
const TWICE = /counts visible text twice\. .*"Name \d+/

const cases: [string, Case, RegExp[]][] = [
  ["empty rows", {}, []],
  ["rows with labels", { rowHtml: '<i aria-label="TEXT"></i>' }, []],
  ["a cell in every row", { rowHtml: "<b>In stock</b>" }, []],
  ["row numbers", { rowHtml: "<b>INDEX</b>" }, []],
  ["a button in each row", { rowHtml: "<button>Edit</button>" }, []],
  ["hidden text", { rowHtml: '<p class="hidden">TEXT</p>' }, []],
  [
    "text the layer shares with appText",
    { isAppText: true, rowHtml: "TEXT" },
    [],
  ],
  ["text drawn twice", { rowHtml: "<b>TEXT</b>" }, [TWICE]],
  [
    "text drawn twice in pieces",
    { rowHtml: "<b>Name <i>INDEX</i></b><b>INDEX items</b>" },
    [TWICE],
  ],
  ["a sort", { change: "sort" }, [STALE]],
  ["an edit", { change: "edit" }, [STALE]],
  ["a sort and a reset", { change: "sort and reset" }, []],
  ["an edit and an update", { change: "edit and update" }, []],
  ["a scroll", { change: "scroll" }, []],
  [
    "wrapped rows",
    {
      isWrapped: true,
      rowHtml: '<div><p class="hidden">TEXT</p></div>',
    },
    [],
  ],
  [
    "wrapped rows drawn twice",
    { isWrapped: true, rowHtml: "<div><p>TEXT</p></div>" },
    [TWICE],
  ],
  ["an edit in wrapped rows", { isWrapped: true, change: "edit" }, [STALE]],
]

async function exercise({ isWrapped, isAppText, rowHtml = "", change }: Case) {
  const url = "/test/page/lib/find-layer-wrap.js"
  const { wrapText }: typeof import("../../src/wrap/index.ts") = await import(
    url
  )
  document.head.insertAdjacentHTML(
    "beforeend",
    "<style>.hidden{visibility:hidden;margin:0}</style>",
  )
  const scroller = document.getElementById("scroller")!
  const track = document.getElementById("track")!
  let names = Array.from({ length: 500 }, (_, i) => `Name ${i}`)
  track.style.height = `${names.length * 20}px`
  const drawn = track.appendChild(document.createElement("div"))
  function render() {
    const first = Math.floor(scroller.scrollTop / 20)
    drawn.innerHTML = names
      .slice(first, first + 16)
      .map(
        (text, k) =>
          `<div style="position:absolute;top:${(first + k) * 20}px;height:20px">${rowHtml.replaceAll("TEXT", text).replaceAll("INDEX", String(first + k))}</div>`,
      )
      .join("")
  }
  render()
  scroller.addEventListener("scroll", render)
  const layer = window.lib.createTextLayer({
    container: track,
    scrollElement: scroller,
    count: names.length,
    rowHeight: 20,
    wrap: isWrapped ? wrapText : undefined,
    visibleText: isAppText ? window.appText() : undefined,
    getText: (i) =>
      isWrapped || isAppText
        ? names[i]
        : [names[i], `${i} items`, "In stock", `${i}`],
  })
  if (change?.startsWith("sort")) names = names.toReversed()
  if (change?.startsWith("edit")) names[2] = "Edited"
  if (change === "scroll") scroller.scrollTop = 4000
  if (change) render()
  if (change === "sort and reset") layer.reset()
  if (change === "edit and update") layer.update(2)
  // The layer checks a frame after 500 ms without a change. Counting longer from
  // the same changes, then a frame, comes after it on a slow machine too.
  const hasChecked = () =>
    new Promise((resolve) => {
      let timer = 0
      let frame = 0
      const wait = () => {
        clearTimeout(timer)
        cancelAnimationFrame(frame)
        timer = window.setTimeout(() => {
          frame = requestAnimationFrame(resolve)
        }, 700)
      }
      new MutationObserver(wait).observe(track, {
        childList: true,
        characterData: true,
        subtree: true,
      })
      document.addEventListener("scroll", wait, true)
      wait()
    })
  await hasChecked()
  render()
  await hasChecked()
  layer.destroy()
}

for (const [engine, type] of engines)
  test(`${engine} warnings`, { concurrency: 8 }, async (t) => {
    const browser = await type.launch()
    t.after(() => browser.close())
    await Promise.all(
      cases.map(([name, input, expected]) =>
        t.test(name, async () => {
          const page = await browser.newPage()
          const warnings: string[] = []
          page.on("console", (message) => {
            const text = message.text()
            if (text.startsWith("find-layer:") && !text.includes("px tall"))
              warnings.push(text)
          })
          await page.goto(`${base}test/unit/fixture.html`)
          await page.waitForFunction(() => window.ready)
          await page.evaluate(exercise, input)
          await page.close()
          assert.equal(warnings.length, expected.length, warnings.join("\n"))
          expected.forEach((pattern, i) => assert.match(warnings[i], pattern))
        }),
      ),
    )
  })
