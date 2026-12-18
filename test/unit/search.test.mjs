// The app search engine on the main thread, in Node.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createAppSearch, createLocalSource } from "../../dist/search/index.js"

const rows = Array.from({ length: 50000 }, (_, i) => [`ID-${i}`, i % 10 === 3 ? "Tyrell corp" : "acme", `note ${i}`])
const getText = (i) => rows[i]

test("counts, steps, wraps and finds the cell offset", async () => {
  const source = createLocalSource({ count: rows.length, getText, mainThread: true })
  const landed = []
  const search = createAppSearch({ source, scrollToRow: (i) => landed.push(i) })
  await search.search("tyrell")
  assert.equal(search.state.count, 5000)
  assert.equal(search.state.done, true)
  assert.deepEqual(await search.next(), { row: 3, cell: 1, start: 0, end: 6 })
  assert.equal((await search.next()).row, 13)
  assert.equal((await search.prev()).row, 3)
  assert.equal((await search.prev()).row, 49993)
  assert.deepEqual(landed, [3, 13, 3, 49993])
  assert.equal(search.toParams().toString(), "find=tyrell&match=5000")
})

test("match case", async () => {
  const source = createLocalSource({ count: rows.length, getText, mainThread: true })
  const search = createAppSearch({ source, scrollToRow() {}, matchCase: true })
  await search.search("tyrell")
  assert.equal(search.state.count, 0)
  await search.search("Tyrell")
  assert.equal(search.state.count, 5000)
})

test("edits mark the count stale, then recount and keep the place", async () => {
  const data = rows.map((r) => [...r])
  const source = createLocalSource({ count: data.length, getText: (i) => data[i], mainThread: true })
  const states = []
  const search = createAppSearch({ source, scrollToRow() {}, recountDelay: 10, onChange: (s) => states.push(s) })
  await search.search("tyrell")
  await search.goTo(2)
  assert.equal(search.state.match.row, 23)
  data[3] = ["ID-3", "acme", "note 3"]
  source.update(3)
  search.invalidate()
  assert.equal(search.state.stale, true)
  await new Promise((r) => setTimeout(r, 200))
  assert.equal(search.state.stale, false)
  assert.equal(search.state.count, 4999)
  assert.equal(search.state.index, 1)
  assert.equal(search.state.match.row, 23)
  assert.ok(states.some((s) => s.stale))
})

test("a new search cancels the running count", async () => {
  const source = createLocalSource({ count: rows.length, getText, mainThread: true })
  const search = createAppSearch({ source, scrollToRow() {} })
  const first = search.search("note")
  await search.search("tyrell")
  await first
  assert.equal(search.state.query, "tyrell")
  assert.equal(search.state.count, 5000)
})

test("loads in slices, and an edit during the load still counts", async () => {
  const data = Array.from({ length: 120000 }, (_, i) => [`ID-${i}`, i % 10 === 3 ? "Tyrell" : "acme"])
  const source = createLocalSource({ count: data.length, getText: (i) => data[i], mainThread: true })
  data[3] = ["ID-3", "acme"]
  source.update(3)
  data.push(["ID-new", "Tyrell"])
  source.insert(data.length - 1, 1)
  const search = createAppSearch({ source, scrollToRow() {} })
  await search.search("tyrell")
  assert.equal(search.state.count, 12000)
  assert.equal(search.state.total, 120001)
  assert.equal((await search.goTo(11999)).row, 120000)
})
