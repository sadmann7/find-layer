import assert from "node:assert/strict"
import { test } from "node:test"
import type { TextLayer } from "find-layer"
import type { SearchSource } from "find-layer/search"
import { createAppSearch, createLocalSource } from "../../dist/search/index.js"

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function layerWithSelection(select = (_row: number) => {}) {
  return {
    element: { ownerDocument: new EventTarget() },
    rowOfSelection: () => 1,
    select,
  } as unknown as TextLayer
}

function localSource() {
  return createLocalSource({
    mainThread: true,
    count: 6,
    getText: (i) => (i % 2 ? "a" : "b"),
  })
}

test("a recount keeps the second occurrence in a cell", async () => {
  const rows = ["x x", "b"]
  const source = createLocalSource({
    count: rows.length,
    getText: (i) => rows[i],
    mainThread: true,
  })
  const restored = deferred()
  let recounting = false
  const search = createAppSearch({
    source,
    scrollToRow() {},
    recountDelay: 0,
    onChange(state) {
      if (recounting && !state.stale && state.match) restored.resolve()
    },
  })
  await search.find("x")
  await search.next()
  const second = await search.next()
  rows[1] = "x"
  source.update(1)
  recounting = true
  search.invalidate()
  await restored.promise
  assert.deepEqual(search.state.match, second)
  assert.equal(search.state.index, 1)
  assert.equal((await search.next())?.row, 1)
  search.destroy()
})

test("recount restores by cell and offset when earlier matches change", async () => {
  const rows = [["x"], ["x", "x x x"], ["x"]]
  const local = createLocalSource({
    count: rows.length,
    getText: (i) => rows[i],
    mainThread: true,
  })
  const source: SearchSource = {
    count: local.count,
    at: local.at,
    indexAtRow: local.indexAtRow,
  }
  let restored = deferred()
  const search = createAppSearch({
    source,
    scrollToRow() {},
    recountDelay: 0,
    onChange(state) {
      if (!state.stale && state.match) restored.resolve()
    },
  })
  async function edit(row: number, value: string[]) {
    rows[row] = value
    local.update(row)
    restored = deferred()
    search.invalidate()
    await restored.promise
    return search.state.match
  }
  await search.find("x")
  const selected = await search.goTo(3)
  assert.deepEqual(await edit(0, ["none"]), selected)
  assert.equal(search.state.index, 2)
  assert.deepEqual(await edit(1, ["x", "  x x"]), selected)
  assert.equal(search.state.index, 1)
  assert.deepEqual(await edit(1, ["x", "x  x"]), {
    row: 1,
    cell: 1,
    start: 3,
    end: 4,
  })
  assert.equal((await edit(1, ["none"]))?.row, 2)
  search.destroy()
  local.destroy?.()
})

test("an edit during restoration recounts from the original occurrence", async () => {
  const rows = ["x x", "x x x x", "x x x x", "b"]
  const source = createLocalSource({
    mainThread: true,
    count: rows.length,
    getText: (i) => rows[i],
  })
  const restored = deferred()
  let changed = false
  const search = createAppSearch({
    source,
    scrollToRow() {},
    recountDelay: 0,
    onChange(state) {
      if (changed && !state.stale && state.match) restored.resolve()
    },
  })
  const indexAtRow = source.indexAtRow
  source.indexAtRow = async (...args) => {
    const index = await indexAtRow(...args)
    if (args[2] === 2 && !changed) {
      changed = true
      rows[0] = "none"
      source.update(0)
      search.invalidate()
    }
    return index
  }
  await search.find("x")
  const selected = await search.goTo(5)
  rows[3] = "edited"
  source.update(3)
  search.invalidate()
  await restored.promise
  assert.deepEqual(search.state.match, selected)
  assert.equal(search.state.index, 3)
  search.destroy()
})

test("retrying a failed reload restores the current match", async () => {
  let offline = false
  const source = createLocalSource({
    count: 2,
    mainThread: true,
    getText() {
      if (offline) throw new Error("offline")
      return "x"
    },
  })
  const search = createAppSearch({ source, scrollToRow() {}, recountDelay: 0 })
  await search.find("x")
  const match = await search.goTo(1)
  for (const fail of [true, false]) {
    offline = fail
    source.reset(2)
    search.invalidate()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(search.state.stale, offline)
  }
  assert.deepEqual(search.state.match, match)
  assert.equal(search.state.index, 1)
  search.destroy()
})

test("a canceled recount cannot restore the old query's match", async () => {
  const source = localSource()
  const started = deferred()
  const count = source.count
  const search = createAppSearch({ source, scrollToRow() {}, recountDelay: 0 })
  await search.find("a")
  await search.goTo(0)
  source.count = (query, options, onProgress, signal) => {
    if (query !== "a") return count(query, options, onProgress, signal)
    started.resolve()
    return new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason)),
    )
  }
  search.invalidate()
  await started.promise
  await search.find("b")
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(search.state.query, "b")
  assert.equal(search.state.index, -1)
  assert.equal(search.state.match, undefined)
})

test("a late count and row lookup cannot change a replacement search", async () => {
  const started = deferred()
  const late = deferred()
  const source: SearchSource = {
    ...localSource(),
    async count(query, _, progress) {
      if (query === "a") await late.promise
      const count = query === "a" ? 3 : 2
      progress({ count, done: true, scanned: 6, total: 6 })
      return count
    },
    async indexAtRow() {
      started.resolve()
      await late.promise
      return 1
    },
  }
  const search = createAppSearch({
    source,
    layer: layerWithSelection(),
    scrollToRow() {},
  })
  const old = search.find("a")
  await search.find("b")
  const step = search.next()
  await started.promise
  await search.find("b")
  late.resolve()
  await old
  assert.equal(await step, undefined)
  assert.equal(search.state.count, 2)
  assert.equal(search.state.index, -1)
})

test("each concurrent next and prev advances from the previous step", async () => {
  const source = localSource()
  const landed: number[] = []
  const search = createAppSearch({
    source,
    scrollToRow: (row) => {
      landed.push(row)
    },
  })
  await search.find("a")
  await search.next()
  const reply = deferred()
  const at = source.at
  source.at = async (...args) => {
    await reply.promise
    return at(...args)
  }
  const requests = [search.next(), search.next(), search.prev(), search.prev()]
  reply.resolve()
  await Promise.all(requests)
  assert.deepEqual(landed, [1, 3, 5, 3, 1])
  assert.equal(search.state.index, 0)
})

test("clearing or replacing the query during scroll prevents selection", async () => {
  for (const clear of [true, false]) {
    const scrolling = deferred()
    const finish = deferred()
    const selected: number[] = []
    const search = createAppSearch({
      source: localSource(),
      layer: layerWithSelection((row) => selected.push(row)),
      scrollToRow() {
        scrolling.resolve()
        return finish.promise
      },
    })
    await search.find("a")
    const step = search.next()
    await scrolling.promise
    if (clear) search.clear()
    else await search.find("b")
    finish.resolve()
    await step
    assert.deepEqual(selected, [])
  }
})

test("next and prev after clear ignore the layer's selection", async () => {
  const search = createAppSearch({
    source: localSource(),
    layer: layerWithSelection(),
    scrollToRow() {},
  })
  await search.find("a")
  await search.next()
  search.clear()
  assert.equal(await search.next(), undefined)
  assert.equal(await search.prev(), undefined)
})

test("clear ends pending navigation quietly and a new query can step", async () => {
  const source = localSource()
  const started = deferred()
  const at = source.at
  source.at = (query, options, index, signal) => {
    started.resolve()
    return at(query, options, index, signal)
  }
  const search = createAppSearch({ source, scrollToRow() {} })
  await search.find("a")
  const pending = search.goTo(1)
  await started.promise
  search.clear()
  assert.equal(await pending, undefined)
  await search.find("b")
  assert.equal((await search.next())?.row, 0)
})

test("a failed step still rejects and does not block the next step", async () => {
  const source = localSource()
  const at = source.at
  source.at = async () => {
    throw new Error("offline")
  }
  const search = createAppSearch({ source, scrollToRow() {} })
  await search.find("a")
  await assert.rejects(search.next(), /offline/)
  source.at = at
  assert.equal((await search.next())?.row, 1)
})

test("a step during a recount wins over restoring the previous match", async () => {
  const source = localSource()
  const started = deferred()
  const finish = deferred()
  const { indexAtRow } = source
  source.indexAtRow = async (...args) => {
    started.resolve()
    await finish.promise
    return indexAtRow(...args)
  }
  const search = createAppSearch({ source, scrollToRow() {}, recountDelay: 0 })
  await search.find("a")
  await search.next()
  search.invalidate()
  await started.promise
  await search.goTo(2)
  finish.resolve()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(search.state.index, 2)
  assert.equal(search.state.match?.row, 5)
})

test("a recount also waits for steps queued during the first scroll", async () => {
  const started = deferred()
  const finish = deferred()
  const search = createAppSearch({
    source: localSource(),
    recountDelay: 0,
    scrollToRow() {
      started.resolve()
      return finish.promise
    },
  })
  await search.find("a")
  const first = search.next()
  await started.promise
  search.invalidate()
  await new Promise((resolve) => setTimeout(resolve, 0))
  const second = search.next()
  finish.resolve()
  assert.equal((await first)?.row, 1)
  assert.equal((await second)?.row, 3)
  search.destroy()
})

const HITS = 100
const ROWS_PER_HIT = 100

// A log with a hit in the last row of every hundred.
function liveLog() {
  const source = createLocalSource({
    count: HITS * ROWS_PER_HIT,
    mainThread: true,
    getText: (i) => ((i + 1) % ROWS_PER_HIT ? "row" : "hit"),
  })
  let count = HITS * ROWS_PER_HIT
  return {
    source,
    append() {
      source.insert(count, ROWS_PER_HIT)
      count += ROWS_PER_HIT
    },
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

test("next after the last match goes to a match that arrived since the count", async () => {
  const { source, append } = liveLog()
  const search = createAppSearch({ source, scrollToRow() {} })
  await search.find("hit")
  await search.goTo(HITS - 1)
  append()
  search.invalidate()
  assert.equal((await search.next())?.row, 10_099)
  assert.equal(search.state.count, HITS + 1)
  assert.equal((await search.next())?.row, 99)
  append()
  search.invalidate()
  assert.equal((await search.prev())?.row, 10_199)
  search.destroy()
})

test("the count keeps up while rows arrive faster than the recount delay", async () => {
  const { source, append } = liveLog()
  const steps: number[] = []
  const search = createAppSearch({
    source,
    scrollToRow() {},
    recountDelay: 40,
    onChange(state) {
      if (steps.length) steps.push(state.index)
    },
  })
  await search.find("hit")
  const last = await search.goTo(HITS - 1)
  steps.push(HITS - 1)
  for (let i = 0; i < 20; i++) {
    append()
    search.invalidate()
    await wait(10)
  }
  assert.ok(search.state.count > HITS, `${search.state.count}`)
  assert.deepEqual(search.state.match, last)
  assert.deepEqual(new Set(steps), new Set([HITS - 1]))
  await wait(100)
  assert.equal(search.state.count, HITS + 20)
  assert.equal(search.state.stale, false)
  search.destroy()
})

test("edits don't cancel a count slower than the recount delay", async () => {
  const { source, append } = liveLog()
  let canceled = 0
  const count = source.count
  source.count = async (query, options, onProgress, signal) => {
    signal.addEventListener("abort", () => canceled++)
    await wait(30)
    return count(query, options, onProgress, signal)
  }
  const search = createAppSearch({ source, scrollToRow() {}, recountDelay: 0 })
  const found = search.find("hit")
  for (let i = 0; i < 20; i++) {
    append()
    search.invalidate()
    await wait(10)
  }
  await found
  assert.ok(search.state.count > HITS, `${search.state.count}`)
  assert.equal(canceled, 0)
  await wait(100)
  assert.equal(search.state.count, HITS + 20)
  search.destroy()
})

test("next finds the first match to arrive after an empty count", async () => {
  const rows = ["a"]
  const source = createLocalSource({
    count: 1,
    mainThread: true,
    getText: (i) => rows[i],
  })
  const search = createAppSearch({ source, scrollToRow() {} })
  await search.find("hit")
  assert.equal(await search.next(), undefined)
  rows.push("hit")
  source.insert(1)
  search.invalidate()
  assert.equal((await search.next())?.row, 1)
  search.destroy()
})

test("a step after matches were removed lands on a match that still exists", async () => {
  for (const [step, left, start, row] of [
    ["next", 99, 99, 0],
    ["next", 70, 99, 0],
    ["next", 40, 60, 0],
    ["next", 40, 10, 11],
    ["prev", 70, 99, 69],
    ["prev", 40, 60, 39],
    ["prev", 40, 10, 9],
  ] as const) {
    const source = createLocalSource({
      count: 100,
      mainThread: true,
      getText: () => "hit",
    })
    const search = createAppSearch({
      source,
      scrollToRow() {},
      recountDelay: 0,
    })
    await search.find("hit")
    await search.goTo(start)
    source.remove(left, 100 - left)
    search.invalidate()
    const label = `${step} from ${start} of ${left}`
    assert.equal((await search[step]())?.row, row, label)
    await wait(20)
    assert.equal(search.state.count, left, label)
    assert.equal(search.state.index, row, label)
    assert.equal(search.state.stale, false, label)
    search.destroy()
  }
})

test("a failed step during a recount leaves the current match in range", async () => {
  const source = createLocalSource({
    count: 100,
    mainThread: true,
    getText: () => "hit",
  })
  const { at, count } = source
  const search = createAppSearch({ source, scrollToRow() {}, recountDelay: 0 })
  await search.find("hit")
  await search.goTo(60)
  const counting = deferred()
  const finish = deferred()
  source.count = async (...args) => {
    counting.resolve()
    await finish.promise
    return count(...args)
  }
  source.remove(40, 60)
  search.invalidate()
  await counting.promise
  source.at = async () => {
    throw new Error("offline")
  }
  await assert.rejects(search.next(), /offline/)
  source.at = at
  finish.resolve()
  await wait(20)
  assert.equal(search.state.count, 40)
  assert.equal(search.state.index, 39)
  assert.equal(search.state.match?.row, 39)
  search.destroy()
})

test("a count from before an edit can't move a step that came after it", async () => {
  const { source, append } = liveLog()
  const { count } = source
  const search = createAppSearch({ source, scrollToRow() {}, recountDelay: 0 })
  await search.find("hit")
  await search.goTo(HITS - 1)
  const counting = deferred()
  const finish = deferred()
  source.count = async (...args) => {
    const old = await count(...args)
    source.count = count
    counting.resolve()
    await finish.promise
    return old
  }
  search.invalidate()
  await counting.promise
  append()
  search.invalidate()
  const step = await search.next()
  assert.equal(step?.row, 10_099)
  finish.resolve()
  await wait(20)
  assert.deepEqual(search.state.match, step)
  assert.equal(search.state.index, HITS)
  assert.equal(search.state.count, HITS + 1)
  search.destroy()
})
