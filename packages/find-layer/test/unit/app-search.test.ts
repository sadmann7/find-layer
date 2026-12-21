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
    assert.equal(search.state.count, offline ? 0 : 2)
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
  source.indexAtRow = async () => {
    started.resolve()
    await finish.promise
    return 0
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
