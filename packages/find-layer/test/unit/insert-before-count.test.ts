import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { build } from "esbuild"
import { serve } from "../../bench/lib.ts"
import { engines } from "./engines.ts"

type Fixture = typeof import("./insert-before-count.tsx")

let server: import("node:http").Server, base: string
before(async () => {
  const root = path.resolve(import.meta.dirname, "../..")
  await build({
    absWorkingDir: root,
    entryPoints: ["test/unit/insert-before-count.tsx"],
    outfile: "test/page/lib/insert-before-count.js",
    bundle: true,
    format: "esm",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
  })
  ;({ server, base } = await serve(root))
})
after(() => server?.close())

for (const [name, engine] of engines)
  test(`${name} keeps the text when a row is inserted after one with no position`, async (t) => {
    const browser = await engine.launch()
    t.after(() => browser.close())
    const page = await browser.newPage()
    await page.goto(`${base}test/unit/fixture.html`)
    for (const isWrapped of [false, true]) {
      const heights = await page.evaluate(async (isWrapped) => {
        const url = "/test/page/lib/insert-before-count.js"
        const { insertBeforeCount }: Fixture = await import(url)
        return insertBeforeCount(isWrapped)
      }, isWrapped)
      const isShort = heights.some((height) => height < 2000)
      assert.equal(
        isShort,
        false,
        `${isWrapped ? "wrap" : "cells"}: ${heights}`,
      )
    }
  })
