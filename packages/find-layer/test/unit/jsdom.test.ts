// Apps run their own tests in jsdom, which has no layout.
import { test } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { buildSync } from "esbuild"
import { JSDOM, VirtualConsole } from "jsdom"

const { outputFiles } = buildSync({
  stdin: {
    contents: `
      export { createTextLayer } from "./src/core"
      export { appText } from "./src/app-text"
      export { mouseSelection } from "./src/mouse-selection"
    `,
    resolveDir: path.resolve(import.meta.dirname, "../.."),
  },
  bundle: true,
  format: "iife",
  globalName: "lib",
  write: false,
})

const ROWS = `<div id="scroller"><div id="list">
  <p><span class="cell">name</span> <span class="cell">שלום</span></p>
</div></div>`

async function clickIn(hasCSS: boolean, options: string) {
  const errors: unknown[] = []
  const virtualConsole = new VirtualConsole()
  virtualConsole.on("jsdomError", (error) => errors.push(error))
  const { window } = new JSDOM(ROWS, {
    runScripts: "outside-only",
    pretendToBeVisual: true,
    virtualConsole,
  })
  // jsdom 26 and older have no CSS object.
  if (!hasCSS) window.eval("delete window.CSS")
  window.eval(outputFiles[0].text)
  window.eval(`
    var layer = lib.createTextLayer({
      scrollElement: document.getElementById("scroller"),
      container: document.getElementById("list"),
      count: 3,
      columns: [0, 100],
      getText: (i) => ["name", "שלום " + i],
      ...${options},
    })`)
  await new Promise((resolve) => setTimeout(resolve, 250))
  const cell = window.document.querySelector(".cell")!
  for (const target of [cell, cell.parentElement!])
    for (const [type, button] of [
      ["mousedown", 0],
      ["contextmenu", 2],
    ] as const)
      target.dispatchEvent(
        new window.MouseEvent(type, { bubbles: true, button }),
      )
  const text = cell.textContent
  window.eval("layer.setCount(4); layer.measure(); layer.destroy()")
  window.close()
  return { errors, text }
}

const heights = {
  fixed: "rowHeight: 30",
  varying: "getRowStart: (i) => i * 30, getRowSize: () => 30",
}
const extras = {
  "": "",
  " with appText()": "visibleText: lib.appText()",
  " with appText({ cells })": 'visibleText: lib.appText({ cells: ".cell" })',
  " with mouseSelection": "selectable: lib.mouseSelection",
}

for (const hasCSS of [true, false])
  for (const [kind, height] of Object.entries(heights))
    for (const [name, extra] of Object.entries(extras))
      test(`${kind} rows${name} work in jsdom ${hasCSS ? "with" : "without"} window.CSS`, async () => {
        const options = `{ ${height}, ${extra} }`
        const { errors, text } = await clickIn(hasCSS, options)
        assert.deepEqual(errors, [])
        assert.equal(text, "name")
      })
