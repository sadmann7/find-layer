import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { build } from "esbuild"
import { serve } from "../../bench/lib.ts"
import type { ListOptions } from "../page/src/shared.ts"
import { engines } from "./engines.ts"

type Fixture = typeof import("./repeated-rows.tsx")

let server: import("node:http").Server, base: string
before(async () => {
  const root = path.resolve(import.meta.dirname, "../..")
  await build({
    absWorkingDir: root,
    entryPoints: ["test/unit/repeated-rows.tsx"],
    outfile: "test/page/lib/repeated-rows.js",
    bundle: true,
    format: "esm",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
  })
  ;({ server, base } = await serve(root))
})
after(() => server?.close())

async function changeOnce(kind: string) {
  const url = "/test/page/lib/repeated-rows.js"
  const { mountRows }: Fixture = await import(url)
  const rows = Array.from({ length: 1000 }, (_, i): string =>
    i === 510 ? "closed" : "open",
  )
  const log = rows.map((_, i) => (i === 510 ? "timed out" : "GET /health 200"))
  const changes: Record<string, [string[], string[]]> = {
    "insert at the start": [rows, ["open", ...rows]],
    "insert in the middle": [rows, rows.toSpliced(400, 0, "open", "open")],
    "insert near the end": [rows, rows.toSpliced(990, 0, "closed")],
    "insert a new text": [rows, rows.toSpliced(700, 0, "pending")],
    "remove at the start": [rows, rows.slice(1)],
    "remove in the middle": [rows, rows.toSpliced(400, 2)],
    "remove near the end": [
      rows.with(990, "closed"),
      rows.with(990, "closed").toSpliced(985, 1),
    ],
    "remove the only different row": [rows, rows.toSpliced(510, 1)],
    "add log lines and drop old ones": [
      log,
      [...log.slice(3), log[0], log[0], log[0]],
    ],
    "insert and remove far apart": [
      rows,
      rows.toSpliced(900, 1).toSpliced(100, 0, "open", "open"),
    ],
  }
  const wrong: Record<string, number> = {}
  await Promise.all(
    Object.entries(changes).map(async ([name, [from, to]]) => {
      const list = await mountRows(kind, from)
      const row = await list.change(to)
      if (row >= 0) wrong[name] = row
      list.destroy()
    }),
  )
  return wrong
}

async function changeAroundMatch(kind: string) {
  const url = "/test/page/lib/repeated-rows.js"
  const { mountRows }: Fixture = await import(url)
  const rows = Array.from({ length: 1000 }, (_, i): string =>
    i === 510 ? "closed" : "open",
  )
  const list = await mountRows(kind, rows)
  const match = list.layer.select(510, 0, 0, 6)!
  const places = []
  for (const next of [
    ["open", ...rows],
    rows,
    rows.with(100, "closed"),
    rows.with(100, "closed").with(150, "closed"),
    rows.toSpliced(100, 20, ...Array(20).fill("closed")),
    rows.with(100, "pending").with(700, "closed"),
    rows.with(100, "closed").with(120, "closed").with(150, "closed"),
    rows.with(120, "closed"),
    rows.toSpliced(510, 0, "pending", "failed"),
    rows,
    [...rows.slice(3), "open", "open", "open"],
  ]) {
    await list.change(next)
    const { startContainer, startOffset } = match
    const rowsBefore = startContainer
      .textContent!.slice(0, startOffset)
      .split("\n").length
    const row = list.layer.rowOf(startContainer)! + rowsBefore - 1
    places.push([match.toString(), row])
  }
  list.destroy()
  return places
}

async function changeWhileRendering(kind: string) {
  const url = "/test/page/lib/repeated-rows.js"
  const { mountRows }: Fixture = await import(url)
  const rows = Array.from({ length: 1000 }, (_, i): string =>
    i === 510 ? "closed" : "open",
  )
  const list = await mountRows(kind, rows)
  const next = [...rows.slice(1), "open"]
  for (let i = 0; i < 30; i++) {
    list.setRows([...next])
    await new Promise((resolve) => setTimeout(resolve, 80))
  }
  const text = list.layer.rows.heldText(509)
  list.destroy()
  return text
}

async function changeBinding(bundle: string) {
  const { mountList }: typeof import("../page/src/vue.ts") = await import(
    `/test/page/lib/${bundle}.js`
  )
  const host = document.getElementById("scroller")!
  host.replaceChildren()
  let rows = Array.from({ length: 1000 }, (_, i): string =>
    i === 510 ? "closed" : "open",
  )
  const options: ListOptions = {
    ROW: 28,
    count: rows.length,
    getText: (i) => rows[i],
  }
  const { layer, setCount, destroy } = await mountList("core", host, options)
  rows = ["open", ...rows]
  setCount(rows.length)
  const end = performance.now() + 3000
  while (layer.rows.heldText(511) !== "closed" && performance.now() < end)
    await new Promise(requestAnimationFrame)
  const closed = rows.flatMap((_, i) =>
    layer.rows.heldText(i) === "closed" ? [i] : [],
  )
  await destroy!()
  return closed
}

for (const [name, engine] of engines)
  test(`${name} finds the current text of rows that repeat`, async (t) => {
    const browser = await engine.launch()
    t.after(() => browser.close())
    async function run<T, A>(fn: (arg: A) => Promise<T>, arg: A) {
      const page = await browser.newPage()
      await page.goto(`${base}test/unit/fixture.html`)
      const result = await page.evaluate(fn as never, arg)
      await page.close()
      return result as T
    }
    for (const kind of ["core", "tanstack", "wrap"]) {
      await t.test(`${kind}: one insert or removal`, async () => {
        assert.deepEqual(await run(changeOnce, kind), {})
      })
      await t.test(`${kind}: a match keeps its row`, async () => {
        assert.deepEqual(await run(changeAroundMatch, kind), [
          ["closed", 511],
          ["closed", 510],
          ["closed", 510],
          ["closed", 510],
          ["closed", 510],
          ["closed", 510],
          ["closed", 510],
          ["closed", 510],
          ["closed", 512],
          ["closed", 510],
          ["closed", 507],
        ])
      })
      await t.test(`${kind}: a list that keeps rendering`, async () => {
        assert.equal(await run(changeWhileRendering, kind), "closed")
      })
      await t.test(`${kind}: random changes`, async () => {
        const failures = await run(async (kind) => {
          const url = "/test/page/lib/repeated-rows.js"
          const { changeAtRandom }: Fixture = await import(url)
          const seeds = [1, 2, 3, 4, 5, 6, 7, 8]
          const results = seeds.map((seed) => changeAtRandom(kind, seed))
          return (await Promise.all(results)).filter(Boolean)
        }, kind)
        assert.deepEqual(failures, [])
      })
    }
    await t.test("a check runs before the new count", async () => {
      const places = await run(async (url) => {
        const { changeBeforeCount }: Fixture = await import(url)
        return Promise.all([
          changeBeforeCount("add"),
          changeBeforeCount("drop"),
        ])
      }, "/test/page/lib/repeated-rows.js")
      assert.deepEqual(places, [
        { isCurrent: true, count: 1020, place: 1010 },
        { isCurrent: true, count: 999, place: 989 },
      ])
    })
    await t.test("an edited row comes into view with the update", async () => {
      const result = await run(async (url) => {
        const { changeOutOfView }: Fixture = await import(url)
        return changeOutOfView()
      }, "/test/page/lib/repeated-rows.js")
      assert.deepEqual(result, {
        isBelowInView: true,
        isBelowCurrent: true,
        isCurrent: true,
      })
    })
    for (const isWrapped of [false, true])
      await t.test(
        `many rows are added and others dropped (wrapText=${isWrapped})`,
        async () => {
          const result = await run(async (isWrapped) => {
            const url = "/test/page/lib/repeated-rows.js"
            const { addBeforeDropping }: Fixture = await import(url)
            return addBeforeDropping(isWrapped)
          }, isWrapped)
          assert.deepEqual(result, { count: 260, isCurrent: true })
        },
      )
    await t.test("rows change while they are compared", async () => {
      const result = await run(async (url) => {
        const { changeWhileComparing }: Fixture = await import(url)
        return changeWhileComparing()
      }, "/test/page/lib/repeated-rows.js")
      assert.deepEqual(result, { isCurrent: true, place: 8998 })
    })
    for (const hasFindKey of [false, true])
      await t.test(
        `an edit right after a check of 100,000 rows (Find key=${hasFindKey})`,
        async () => {
          const result = await run(async (hasFindKey) => {
            const url = "/test/page/lib/repeated-rows.js"
            const { editAfterCheck }: Fixture = await import(url)
            return editAfterCheck(hasFindKey)
          }, hasFindKey)
          assert.equal(result.wrongRow, -1)
          assert.equal(result.hasStarted, hasFindKey)
          assert.ok(result.wait < 4000, `waited ${result.wait} ms`)
        },
      )
    await t.test("edits in 100,000 rows leave no long task", async () => {
      const result = await run(async (url) => {
        const { longestTask }: Fixture = await import(url)
        return longestTask(40)
      }, "/test/page/lib/repeated-rows.js")
      assert.equal(result.wrongRow, -1)
      assert.ok(result.task < 30, `${result.tasks} ms`)
    })
    await t.test("rows move after they are compared", async () => {
      const wrongRow = await run(async (url) => {
        const { moveAfterComparing }: Fixture = await import(url)
        return moveAfterComparing()
      }, "/test/page/lib/repeated-rows.js")
      assert.equal(wrongRow, -1)
    })
    await t.test("a sort measures the layer once, not per move", async () => {
      const result = await run(async (url) => {
        const { sortRows }: Fixture = await import(url)
        return sortRows()
      }, "/test/page/lib/repeated-rows.js")
      assert.ok(result.isCurrent)
      assert.ok(
        result.measures > 0 && result.measures < 10,
        `${result.measures} measures`,
      )
    })
    await t.test("react-window: a tall row moves", async () => {
      const result = await run(async (url) => {
        const { moveTallRow }: Fixture = await import(url)
        return moveTallRow()
      }, "/test/page/lib/repeated-rows.js")
      assert.deepEqual(result, { row: -1, isInPlace: true })
    })
    await t.test("a correction runs before React commits a row", async () => {
      const result = await run(async (url) => {
        const { correctBeforeCommit }: Fixture = await import(url)
        return correctBeforeCommit()
      }, "/test/page/lib/repeated-rows.js")
      assert.deepEqual(result, {
        isAhead: true,
        isCorrected: true,
        count: 1000,
        wrongRows: [-1, -1],
      })
    })
    for (const kind of ["tanstack", "tanstack-wrap"])
      for (const frames of [0, 3])
        for (const change of ["add", "drop"] as const)
          await t.test(
            `${kind}: a resize ${frames} frames after mount, before React commits (${change})`,
            async () => {
              const result = await run(
                async ({ kind, frames, change }) => {
                  const url = "/test/page/lib/repeated-rows.js"
                  const { resizeBeforeCommit }: Fixture = await import(url)
                  return resizeBeforeCommit(kind, frames, change)
                },
                { kind, frames, change },
              )
              assert.deepEqual(result, {
                isAhead: true,
                count: 1000,
                wrongRow: -1,
                errors: [],
              })
            },
          )
    await t.test("a memoized component misses the new count", async () => {
      const counts = await run(async (url) => {
        const { changeAroundMemo }: Fixture = await import(url)
        return changeAroundMemo()
      }, "/test/page/lib/repeated-rows.js")
      assert.deepEqual(counts, [1000, 1001, 900, 0, 50])
    })
    for (const bundle of ["vue", "svelte", "solid-tanstack", "angular"])
      await t.test(`${bundle}: a row added at the start`, async () => {
        assert.deepEqual(await run(changeBinding, bundle), [511])
      })
  })
