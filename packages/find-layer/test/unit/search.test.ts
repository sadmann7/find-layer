// The app search engine on the main thread, in Node.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createAppSearch, createLocalSource } from "../../dist/search/index.js"

const rows = Array.from({ length: 50000 }, (_, i) => [
  `ID-${i}`,
  i % 10 === 3 ? "Tyrell corp" : "acme",
  `note ${i}`,
])
const getText = (i: number) => rows[i]

test("counts, steps, wraps and finds the cell offset", async () => {
  const source = createLocalSource({
    count: rows.length,
    getText,
    mainThread: true,
  })
  const landed: number[] = []
  const search = createAppSearch({
    source,
    scrollToRow: (i) => {
      landed.push(i)
    },
  })
  await search.find("tyrell")
  assert.equal(search.state.count, 5000)
  assert.equal(search.state.done, true)
  assert.deepEqual(await search.next(), { row: 3, cell: 1, start: 0, end: 6 })
  assert.equal((await search.next())!.row, 13)
  assert.equal((await search.prev())!.row, 3)
  assert.equal((await search.prev())!.row, 49993)
  assert.deepEqual(landed, [3, 13, 3, 49993])
  assert.equal(search.toParams().toString(), "find=tyrell&match=5000")
})

test("the deprecated search method still counts and steps through matches", async () => {
  const source = createLocalSource({ count: 10, getText, mainThread: true })
  const search = createAppSearch({ source, scrollToRow() {} })
  await search.search("tyrell")
  assert.equal(search.state.count, 1)
  assert.equal((await search.next())!.row, 3)
})

test("match case", async () => {
  const source = createLocalSource({
    count: rows.length,
    getText,
    mainThread: true,
  })
  const search = createAppSearch({ source, scrollToRow() {}, matchCase: true })
  await search.find("tyrell")
  assert.equal(search.state.count, 0)
  await search.find("Tyrell")
  assert.equal(search.state.count, 5000)
})

test("edits mark the count stale, then recount and keep the place", async () => {
  const data = rows.map((r) => [...r])
  const source = createLocalSource({
    count: data.length,
    getText: (i) => data[i],
    mainThread: true,
  })
  const states: import("find-layer/search").AppSearchState[] = []
  let recounting = false
  let doneRecounting!: () => void
  const recounted = new Promise<void>((resolve) => {
    doneRecounting = resolve
  })
  const search = createAppSearch({
    source,
    scrollToRow() {},
    recountDelay: 10,
    onChange: (s) => {
      states.push(s)
      if (recounting && !s.stale && s.done && s.match) doneRecounting()
    },
  })
  await search.find("tyrell")
  await search.goTo(2)
  assert.equal(search.state.match!.row, 23)
  data[3] = ["ID-3", "acme", "note 3"]
  source.update(3)
  recounting = true
  search.invalidate()
  assert.equal(search.state.stale, true)
  await recounted
  assert.equal(search.state.stale, false)
  assert.equal(search.state.count, 4999)
  assert.equal(search.state.index, 1)
  assert.equal(search.state.match!.row, 23)
  assert.ok(states.some((s) => s.stale))
})

test("a new search cancels the running count", async () => {
  const source = createLocalSource({
    count: rows.length,
    getText,
    mainThread: true,
  })
  const search = createAppSearch({ source, scrollToRow() {} })
  const first = search.find("note")
  await search.find("tyrell")
  await first
  assert.equal(search.state.query, "tyrell")
  assert.equal(search.state.count, 5000)
})

test("loads in slices, and an edit during the load still counts", async () => {
  const data = Array.from({ length: 120000 }, (_, i) => [
    `ID-${i}`,
    i % 10 === 3 ? "Tyrell" : "acme",
  ])
  const source = createLocalSource({
    count: data.length,
    getText: (i) => data[i],
    mainThread: true,
  })
  data[3] = ["ID-3", "acme"]
  source.update(3)
  data.push(["ID-new", "Tyrell"])
  source.insert(data.length - 1, 1)
  const search = createAppSearch({ source, scrollToRow() {} })
  await search.find("tyrell")
  assert.equal(search.state.count, 12000)
  assert.equal(search.state.total, 120001)
  assert.equal((await search.goTo(11999))!.row, 120000)
})

test("inserts, removes and updates across chunk edges keep counts and places right", async () => {
  const data = Array.from({ length: 45000 }, (_, i) => [
    `ID-${i}`,
    i % 7 === 0 ? "Tyrell" : "acme",
    `n${i}`,
  ])
  const source = createLocalSource({
    count: data.length,
    getText: (i) => data[i],
    mainThread: true,
  })
  const search = createAppSearch({ source, scrollToRow() {} })
  const { signal } = new AbortController()
  await search.find("tyrell")
  let seed = 3
  const rnd = (n: number) =>
    (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) % n
  const fresh = (k: number) => [
    `NEW-${k}`,
    k % 2 ? "Tyrell" : "",
    k % 3 ? "fresh" : "a tyrell tyrell",
  ]
  for (let step = 0; step < 40; step++) {
    const kind = step % 3
    const at =
      kind === 0 && step % 2
        ? data.length
        : step % 5 === 0
          ? Math.min(data.length - 1, 20000 * (1 + rnd(2)) - rnd(3))
          : rnd(data.length)
    const n = 1 + rnd(step % 4 === 0 ? 30000 : 50)
    if (kind === 0) {
      data.splice(
        at,
        0,
        ...Array.from({ length: n }, (_, k) => fresh(step * 100000 + k)),
      )
      source.insert(at, n)
    } else if (kind === 1) {
      const m = Math.min(n, data.length - at)
      data.splice(at, m)
      source.remove(at, m)
    } else {
      data[at] = fresh(step)
      source.update(at)
    }

    const expected = []
    for (let row = 0; row < data.length; row++) {
      for (let cell = 0; cell < data[row].length; cell++) {
        for (const hit of data[row][cell].matchAll(/tyrell/gi)) {
          expected.push({
            row,
            cell,
            start: hit.index,
            end: hit.index + hit[0].length,
          })
        }
      }
    }
    await search.find("tyrell")
    const { count, scanned, total } = search.state
    assert.equal(scanned, data.length)
    assert.equal(total, data.length)
    assert.equal(count, expected.length, `count after edit ${step}`)
    for (const k of [0, 1, rnd(count), count - 1]) {
      const match = await search.goTo(k)
      assert.deepEqual(match, expected[k], `match ${k} after edit ${step}`)
    }
    for (const row of [at, rnd(data.length), data.length]) {
      const index = await source.indexAtRow("tyrell", {}, row, signal)
      assert.equal(
        index,
        expected.filter((hit) => hit.row < row).length,
        `index at row ${row} after edit ${step}`,
      )
    }
  }
  search.destroy()
})

test("an empty query finishes instead of hanging", async () => {
  const source = createLocalSource({
    count: 3,
    getText: () => "hello",
    mainThread: true,
  })
  const { signal } = new AbortController()
  const timeout = new Promise((_, reject) =>
    setTimeout(
      () => reject(new Error("an empty query never finished")),
      2000,
    ).unref(),
  )
  await Promise.race([
    (async () => {
      assert.equal(await source.at("", {}, 0, signal), undefined)
      assert.equal(await source.indexAtRow("", {}, 1, signal), 0)
    })(),
    timeout,
  ])
})

test("edits during a sliced load keep the rows already read", async () => {
  const rows = Array<string>(75000).fill("log")
  let reads = 0
  const source = createLocalSource({
    count: rows.length,
    mainThread: true,
    getText(i) {
      if (i === 0) reads++
      return rows[i]
    },
  })
  const { signal } = new AbortController()
  const pending = source.count("hit", {}, () => {}, signal)
  rows.push("hit")
  source.insert(rows.length - 1)
  rows[7] = "hit"
  source.update(7)
  rows.splice(24999, 3)
  source.remove(24999, 3)
  await new Promise((resolve) => setTimeout(resolve, 0))
  rows.splice(3, 0, "hit")
  source.insert(3)
  rows.splice(49998, 3)
  source.remove(49998, 3)
  assert.equal(await pending, 3)
  assert.equal((await source.at("hit", {}, 1, signal))?.row, 8)
  assert.equal((await source.at("hit", {}, 2, signal))?.row, rows.length - 1)
  assert.equal(reads, 1)
  source.destroy?.()
})
