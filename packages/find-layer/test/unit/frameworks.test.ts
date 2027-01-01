import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { build } from "esbuild"
import { svelte } from "../../scripts/lists.ts"
import { engines } from "./engines.ts"
import { addLayerReaders } from "./layer-dom.ts"
import type { ListOptions } from "../page/src/shared.ts"
import { serve } from "../../bench/lib.ts"

let server: import("node:http").Server, base: string
before(async () => {
  const root = path.resolve(import.meta.dirname, "../..")
  await build({
    absWorkingDir: root,
    entryPoints: ["test/page/src/solid-virtua.ts"],
    outfile: "test/page/lib/solid-virtua-dev.js",
    bundle: true,
    format: "esm",
    conditions: ["development"],
    define: { "process.env.NODE_ENV": '"development"' },
  })
  await build({
    absWorkingDir: root,
    entryPoints: ["test/unit/replacement.tsx"],
    outfile: "test/page/lib/replacement.js",
    bundle: true,
    format: "esm",
    jsx: "automatic",
    plugins: [svelte],
    define: { "process.env.NODE_ENV": '"production"', ngDevMode: "false" },
  })
  await build({
    absWorkingDir: root,
    entryPoints: ["test/unit/in-place.ts"],
    outfile: "test/page/lib/in-place.js",
    bundle: true,
    format: "esm",
  })
  ;({ server, base } = await serve(root))
})
after(() => server?.close())

async function filterRows({ bundle, kind }: { bundle: string; kind: string }) {
  const { mountList }: typeof import("../page/src/vue.ts") = await import(
    `/test/page/lib/${bundle}.js`
  )
  const host = document.getElementById("scroller")!
  host.replaceChildren()
  const all = Array.from({ length: 6000 }, (_, i) => `row ${i}`)
  let rows = all
  const list = await mountList(kind, host, {
    ROW: 28,
    count: rows.length,
    getText: (i) => rows[i],
  })
  const { layer } = list
  const node = layer.select(4, 0, 0, 5)!.startContainer
  rows = all.filter((_, i) => i % 2 === 0)
  list.setCount(rows.length)
  await new Promise<number>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  )
  const selection = getSelection()!
  const result = {
    count: layer.count,
    selected: selection.toString(),
    isSameNode: selection.anchorNode === node,
    row: layer.rowOfSelection(),
    last: layer.rows.heldText(rows.length - 1),
  }
  await list.destroy?.()
  return result
}

async function exercise({ bundle, kind }: { bundle: string; kind: string }) {
  const { mountList }: typeof import("../page/src/vue.ts") = await import(
    `/test/page/lib/${bundle}.js`
  )
  const host = document.getElementById("scroller")!
  host.replaceChildren()
  const rows: string[] = []
  const options: ListOptions = {
    ROW: 28,
    count: rows.length,
    getText: () => "stale",
  }
  if (bundle === "solid-tanstack" && kind === "tanstack") {
    options.measured = true
    options.paddingEnd = (count) => (3 - count) * options.ROW
  }
  const list = await mountList(kind, host, options)
  const { layer } = list
  const track = layer.element.parentNode!
  const snapshots: { count: number; text: string; same: boolean }[] = []
  async function snapshot() {
    await new Promise<number>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    )
    snapshots.push({
      count: layer.count,
      text: textOf(layer.element).trim(),
      same:
        track.querySelector(".fl-layer") === layer.element &&
        track.querySelectorAll(".fl-layer").length === 1,
    })
  }

  await snapshot()
  rows.push("first", "last")
  options.getText = (i) => rows[i]
  list.setCount(rows.length)
  await snapshot()
  const match = layer.select(1, 0, 0, 4)
  rows[0] = "edited"
  layer.update(0)
  await snapshot()
  rows.splice(1, 0, "middle")
  layer.insert(1)
  list.setCount(rows.length)
  await snapshot()
  const height = layer.element.offsetHeight
  rows.splice(0, 1)
  layer.remove(0)
  list.setCount(rows.length)
  await snapshot()
  const selected = match?.toString()
  rows.pop()
  list.setCount(rows.length)
  await snapshot()
  rows.pop()
  list.setCount(0)
  await snapshot()
  rows.push("back")
  list.setCount(1)
  await snapshot()
  await list.destroy()
  return {
    snapshots,
    selected,
    height,
    removed: !track.contains(layer.element),
  }
}

async function measureInsert(bundle: string) {
  const { mountList }: typeof import("../page/src/vue.ts") = await import(
    `/test/page/lib/${bundle}.js`
  )
  const host = document.getElementById("scroller")!
  host.replaceChildren()
  const list = await mountList("virtua", host, {
    ROW: 32,
    count: 1000,
    measured: true,
    getText: (i) => String(i),
  })
  const readHeight = () =>
    new Promise<number>((resolve) =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => resolve(list.layer.element.offsetHeight)),
      ),
    )
  await readHeight()
  list.layer.insert(499)
  list.setCount(1001)
  const height = await readHeight()
  await list.destroy()
  return height
}

for (const [, engine] of engines) {
  test(engine.name() + " framework bindings", async (t) => {
    const browser = await engine.launch()
    t.after(() => browser.close())
    await t.test("Solid 2 unmounts in development mode", async (t) => {
      const page = await browser.newPage()
      await addLayerReaders(page)
      t.after(() => page.close())
      await page.goto(`${base}test/unit/fixture.html`)
      const result = await page.evaluate(exercise, {
        bundle: "solid-virtua-dev",
        kind: "virtua",
      })
      assert.equal(result.removed, true)
    })
    await t.test("Vue follows rows sorted in place", async (t) => {
      const page = await browser.newPage()
      t.after(() => page.close())
      await page.goto(`${base}test/unit/fixture.html`)
      const text = await page.evaluate(async () => {
        const url = "/test/page/lib/in-place.js"
        const fixture: typeof import("./in-place.ts") = await import(url)
        return fixture.sortInPlace(document.getElementById("scroller")!)
      })
      assert.deepEqual(text, ["a", "b", "c"])
    })
    for (const [bundle, kind] of [
      ["lists", "virtua"],
      ["lists", "react-window"],
      ["vue", "tanstack"],
      ["svelte", "tanstack"],
      ["solid-tanstack", "tanstack"],
      ["angular", "tanstack"],
    ])
      await t.test(`${bundle} ${kind} keeps a match in a filter`, async (t) => {
        const page = await browser.newPage()
        await addLayerReaders(page)
        t.after(() => page.close())
        await page.goto(`${base}test/unit/fixture.html`)
        assert.deepEqual(await page.evaluate(filterRows, { bundle, kind }), {
          count: 3000,
          selected: "row 4",
          isSameNode: true,
          row: 2,
          last: "row 5998",
        })
      })
    const frameworks = ["vue", "svelte", "solid", "angular"]
    for (const kind of ["react", ...frameworks, "solid-tanstack"]) {
      await t.test(
        `${kind} follows container and scroll element replacements`,
        async (t) => {
          const page = await browser.newPage()
          await addLayerReaders(page)
          t.after(() => page.close())
          await page.goto(`${base}test/unit/fixture.html`)
          const result = await page.evaluate(async (kind) => {
            const url = "/test/page/lib/replacement.js"
            const fixture: typeof import("./replacement.tsx") = await import(
              url
            )
            return fixture.exercise(kind)
          }, kind)
          assert.deepEqual(result, {
            stable: true,
            reattached: true,
            rebound: true,
            detached: true,
            restored: true,
            cleaned: true,
          })
        },
      )
    }
    for (const framework of frameworks) {
      await t.test(
        `${framework} remeasures virtua after a middle insert`,
        async () => {
          const page = await browser.newPage()
          await addLayerReaders(page)
          try {
            await page.goto(`${base}test/unit/fixture.html`)
            const bundle = framework === "solid" ? "solid-virtua" : framework
            assert.equal(await page.evaluate(measureInsert, bundle), 1001 * 32)
          } finally {
            await page.close()
          }
        },
      )
    }
    for (const framework of [...frameworks, "lit"]) {
      const kinds =
        framework === "lit" ? ["virtualizer"] : ["core", "tanstack", "virtua"]
      for (const kind of kinds) {
        await t.test(
          `${framework} ${kind} mounts, follows edits and unmounts`,
          async () => {
            const page = await browser.newPage()
            await addLayerReaders(page)
            const errors: string[] = []
            page.on("pageerror", (error) => errors.push(error.message))
            try {
              await page.goto(`${base}test/unit/fixture.html`)
              const bundle =
                framework === "solid"
                  ? kind === "virtua"
                    ? "solid-virtua"
                    : "solid-tanstack"
                  : framework
              const result = await page.evaluate(exercise, { bundle, kind })
              assert.deepEqual(errors, [])
              assert.deepEqual(result.snapshots, [
                { count: 0, text: "", same: true },
                { count: 2, text: "first\nlast", same: true },
                { count: 2, text: "edited\nlast", same: true },
                { count: 3, text: "edited\nmiddle\nlast", same: true },
                { count: 2, text: "middle\nlast", same: true },
                { count: 1, text: "middle", same: true },
                { count: 0, text: "", same: true },
                { count: 1, text: "back", same: true },
              ])
              assert.equal(result.height, 3 * 28)
              assert.equal(result.selected, "last")
              assert.equal(result.removed, true)
            } finally {
              await page.close()
            }
          },
        )
      }
    }
  })
}
