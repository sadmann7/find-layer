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
      export { wrapText } from "./src/wrap"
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

async function clickIn(isNew: boolean, options: string) {
  const errors: unknown[] = []
  const virtualConsole = new VirtualConsole()
  virtualConsole.on("jsdomError", (error) => errors.push(error))
  const { window } = new JSDOM(ROWS, {
    runScripts: "outside-only",
    pretendToBeVisual: true,
    virtualConsole,
  })
  // jsdom 26 has no CSS object, and jsdom 20 no onbeforematch either.
  if (!isNew)
    window.eval("delete window.CSS; delete HTMLElement.prototype.onbeforematch")
  window.eval(outputFiles[0].text)
  window.eval(`
    var layer = lib.createTextLayer({
      scrollElement: document.getElementById("scroller"),
      container: document.getElementById("list"),
      count: 300,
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
  // A double click on the list selects text in its rows.
  window.eval(`
    const hidden = [...layer.element.querySelectorAll("[hidden]")].at(-1)
    getSelection().selectAllChildren(hidden.querySelector(".fl-row") ?? hidden)`)
  await new Promise((resolve) => setTimeout(resolve, 100))
  const text = cell.textContent
  window.eval("layer.setCount(301); layer.measure(); layer.destroy()")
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
  " with scrollToRow": "scrollToRow() {}",
  " with wrapText": "wrap: lib.wrapText, getText: (i) => `hello ${i}`",
}

for (const isNew of [true, false])
  for (const [kind, height] of Object.entries(heights))
    for (const [name, extra] of Object.entries(extras))
      test(`${kind} rows${name} work in ${isNew ? "new" : "old"} jsdom`, async () => {
        const options = `{ ${height}, ${extra} }`
        const { errors, text } = await clickIn(isNew, options)
        assert.deepEqual(errors, [])
        assert.equal(text, "name")
      })
