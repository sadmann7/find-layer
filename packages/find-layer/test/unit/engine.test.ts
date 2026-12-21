import assert from "node:assert/strict"
import { test } from "node:test"
import type { TextLayer } from "find-layer"
import { createAppSearch, createLocalSource } from "../../dist/search/index.js"
import { engine, type EngineReply } from "../../src/search/engine.ts"

const { signal } = new AbortController()

test("long rows make progress within a single batch", async (t) => {
  let time = 0
  t.mock.method(Date, "now", () => (time += 20))
  const value = "x".repeat(32768) + " hit "
  const source = createLocalSource({
    count: 1000,
    mainThread: true,
    getText: (i) => value + i + "!",
  })
  const progress: number[] = []
  const total = await source.count(
    "hit",
    { matchCase: true },
    (p) => progress.push(p.scanned),
    signal,
  )
  assert.equal(total, 1000)
  assert.ok(progress.some((n) => n > 0 && n < 1000))
  source.remove(200, 600)
  assert.equal((await source.at("199!", {}, 0, signal))?.row, 199)
  assert.equal((await source.at("800!", {}, 0, signal))?.row, 200)
  source.destroy?.()
})

test("prepending long rows keeps search chunks balanced", async (t) => {
  let time = 0
  t.mock.method(Date, "now", () => (time += 20))
  const value = "x".repeat(32760) + " hit"
  const source = createLocalSource({
    count: 256,
    mainThread: true,
    getText: () => value,
  })
  for (let i = 0; i < 10; i++) source.insert(0)
  let chunks = 0
  const total = await source.count(
    "hit",
    { matchCase: true },
    (p) => {
      if (!p.done) chunks++
    },
    signal,
  )
  assert.equal(total, 266)
  assert.ok(chunks > 1 && chunks < 5)
  source.destroy?.()
})

test("the row count includes every match in the last row", async () => {
  const rows = ["a", "b", "aa"]
  const source = createLocalSource({
    mainThread: true,
    count: rows.length,
    getText: (i) => rows[i],
  })
  const total = await source.count("a", {}, () => {}, signal)
  assert.equal(await source.indexAtRow("a", {}, 2, signal), 1)
  assert.equal(await source.indexAtRow("a", {}, rows.length, signal), total)
  assert.equal(await source.indexAtRow("a", {}, rows.length + 1, signal), total)
})

test("a failed load rejects requests until the source is reset", async () => {
  for (const failedRow of [5, 25010]) {
    const error = new Error("Row unavailable")
    let missing = true
    const source = createLocalSource({
      mainThread: true,
      count: 30000,
      getText(i) {
        if (missing && i === failedRow) throw error
        return "word"
      },
    })
    const count = () => source.count("word", {}, () => {}, signal)
    const pending = count()
    const match = source.at("word", {}, 0, signal)
    await Promise.all([
      assert.rejects(pending, error),
      assert.rejects(match, error),
    ])
    await assert.rejects(count(), error)
    missing = false
    source.reset(10)
    assert.equal(await count(), 10)
    source.destroy?.()
  }
})

test("next wraps from a selection on the last row", async () => {
  const rows = ["a", "b", "a"]
  const source = createLocalSource({
    mainThread: true,
    count: rows.length,
    getText: (i) => rows[i],
  })
  const layer = {
    element: { ownerDocument: new EventTarget() },
    rowOfSelection: () => 2,
    select() {},
  } as unknown as TextLayer
  const search = createAppSearch({ source, layer, scrollToRow() {} })
  await search.find("a")
  assert.equal((await search.next())?.row, 0)
  search.destroy()
})

for (const query of ["b\nb", "a\tb"]) {
  test(`matches cannot cross a ${query.includes("\n") ? "row" : "cell"} boundary`, async () => {
    const rows = ["a", ["a", "b"], "ba"]
    const source = createLocalSource({
      mainThread: true,
      count: rows.length,
      getText: (i) => rows[i],
    })
    for (const matchCase of [true, false]) {
      const options = { matchCase }
      const count = await source.count(query, options, () => {}, signal)
      const match = await source.at(query, options, 0, signal)
      const index = await source.indexAtRow(query, options, 2, signal)
      assert.deepEqual(
        { count, match, index },
        { count: 0, match: undefined, index: 0 },
      )
    }
  })
}

test("inserting 150,000 rows preserves the rows on both sides", async () => {
  let rows = Array.from({ length: 10 }, (_, i) => `row ${i}`)
  const source = createLocalSource({
    mainThread: true,
    count: rows.length,
    getText: (i) => rows[i],
  })
  const added = Array<string>(150000).fill("new")
  rows = rows.slice(0, 5).concat(added, rows.slice(5))
  source.insert(5, added.length)
  assert.equal(await source.count("new", {}, () => {}, signal), added.length)
  assert.equal((await source.at("row 4", {}, 0, signal))?.row, 4)
  assert.equal((await source.at("row 5", {}, 0, signal))?.row, 150005)
})

test("a removal past the end keeps the last remaining row editable", async () => {
  const rows = Array<string>(10).fill("hit")
  const source = createLocalSource({
    mainThread: true,
    count: rows.length,
    getText: (i) => rows[i],
  })
  const search = createAppSearch({ source, scrollToRow() {} })
  rows.splice(8, 5)
  source.remove(8, 5)
  rows[7] = "miss"
  source.update(7)
  await search.find("hit")
  assert.equal(search.state.total, 8)
  assert.equal(search.state.scanned, 8)
  assert.equal(search.state.count, 7)
  search.destroy()
})

test("late cancels leave no IDs behind after requests finish", () => {
  const replies: EngineReply[] = []
  const receive = engine((reply) => replies.push(reply))
  receive({ type: "load", lines: ["a", "b", "a"] })
  for (let id = 1; id <= 1000; id++) {
    receive({ type: "at", id, query: "a", n: 0 })
    receive({ type: "cancel", id })
  }
  receive({ type: "count", id: 1, query: "b" })
  assert.equal(replies.at(-1)?.type, "done")
  assert.equal(replies.at(-1)?.count, 1)
})

for (const continuous of [false, true]) {
  test(`a count finishes on one revision through ${continuous ? "continuous edits" : "a prepend"}`, async (t) => {
    let time = 0
    t.mock.method(Date, "now", () => (time += 20))
    const lines = Array<string>(40000).fill("")
    lines[8] = lines[20008] = "hit"
    let edits = 0
    const result = await new Promise<EngineReply>((resolve) => {
      const receive = engine((reply) => {
        if (reply.type === "done") resolve(reply)
        if (reply.type !== "progress") return
        if (!edits || (continuous && edits < 10)) {
          const added = edits ? ["hit"] : Array<string>(20000).fill("")
          edits++
          receive({ type: "splice", start: 0, removed: 0, lines: added })
        }
      })
      receive({ type: "load", lines })
      receive({ type: "count", id: 1, query: "hit" })
    })
    assert.equal(edits, continuous ? 2 : 1)
    assert.deepEqual(result, {
      id: 1,
      type: "done",
      count: continuous ? 3 : 2,
      revision: 1 + edits,
      scanned: continuous ? 60001 : 60000,
      total: continuous ? 60001 : 60000,
    })
  })
}

test("cancel during the last progress event stops completion", async (t) => {
  let time = 0
  t.mock.method(Date, "now", () => (time += 20))
  const replies: EngineReply[] = []
  const receive = engine((reply) => replies.push(reply))
  receive({ type: "load", lines: ["ab"] })
  receive({ type: "count", id: 1, query: "a" })
  receive({ type: "cancel", id: 1 })
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.deepEqual(
    replies.map((r) => r.type),
    ["progress"],
  )
})

test("destroy stops a sliced load even with a restart pending", async () => {
  let reads = 0
  const source = createLocalSource({
    mainThread: true,
    count: 60000,
    getText() {
      reads++
      return "text"
    },
  })
  source.reset(60001)
  const pending = source
    .count("text", {}, () => {}, signal)
    .catch((error: DOMException) => error.name)
  source.destroy!()
  const initial = reads
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(reads, initial)
  assert.equal(await pending, "AbortError")
})

test("case folding keeps match offsets accurate after length-changing characters", async () => {
  const rows = ["\u0130stanbul needle"]
  const source = createLocalSource({
    mainThread: true,
    count: rows.length,
    getText: (i) => rows[i],
  })
  const match = await source.at("needle", { matchCase: false }, 0, signal)
  assert.deepEqual(match, { row: 0, cell: 0, start: 9, end: 15 })
  assert.equal(rows[0].slice(match!.start, match!.end), "needle")
})

test("a final sigma still matches when an edit changes its chunk neighbors", async () => {
  const rows = Array<string>(20001).fill("")
  rows[10001] = "ΟΣ"
  rows[20000] = "\u0130"
  const source = createLocalSource({
    mainThread: true,
    count: rows.length,
    getText: (i) => rows[i],
  })
  assert.equal((await source.at("ος", {}, 0, signal))?.row, 10001)
  rows.shift()
  source.remove(0)
  assert.equal((await source.at("ος", {}, 0, signal))?.row, 10000)
})

test("a reset during a count never reports a partially loaded source", async (t) => {
  let time = 0
  t.mock.method(Date, "now", () => (time += 20))
  let text = "old"
  const source = createLocalSource({
    mainThread: true,
    count: 40000,
    getText: () => text,
  })
  const total = await source.count(
    "new",
    {},
    (progress) => {
      if (progress.done || text === "new") return
      text = "new"
      source.reset(120000)
    },
    signal,
  )
  assert.equal(total, 120000)
  source.destroy?.()
})
