// The search engine runs in a worker or on the main thread.

export interface EngineMessage {
  type: "load" | "splice" | "count" | "at" | "atRow" | "cancel"
  id?: number
  revision?: number
  start?: number
  lines?: string[]
  removed?: number
  query?: string
  matchCase?: boolean
  n?: number
  row?: number
}

export interface EngineReply {
  id: number
  type: "progress" | "done" | "match" | "index"
  count?: number
  scanned?: number
  total?: number
  revision?: number
  row?: number
  cell?: number
  start?: number
  end?: number
  index?: number
}

export function engine(post: (reply: EngineReply) => void) {
  interface Chunk {
    text: string
    lower: string | undefined
    starts: Int32Array
    rows: number
  }
  const CHUNK = 20000
  // The rows are kept only as chunk text; an edit splits the chunks it
  // touches back into lines.
  let chunks: Chunk[] = []
  let total = 0
  let revision = 0
  let cacheKey = ""
  let counts: number[] = []
  const paused = new Set<number>()

  function makeChunk(part: string[]): Chunk {
    const starts = new Int32Array(part.length)
    let at = 0
    for (let i = 0; i < part.length; i++) {
      starts[i] = at
      at += part[i].length + 1
    }
    return { text: part.join("\n"), lower: undefined, starts, rows: part.length }
  }

  function linesFrom(c: number, end = chunks.length): string[] {
    const out: string[] = []
    for (let k = c; k < end; k++) if (chunks[k].rows) for (const line of chunks[k].text.split("\n")) out.push(line)
    return out
  }

  function rechunk(from: number, lines: string[]) {
    chunks.length = from
    for (let i = 0; i < lines.length; i += CHUNK) chunks.push(makeChunk(lines.slice(i, i + CHUNK)))
    total = from * CHUNK + lines.length
    cacheKey = ""
  }

  function splice(start: number, removed: number, added: string[]) {
    const from = Math.floor(start / CHUNK)
    if (removed === added.length) {
      const end = Math.min(chunks.length, Math.floor((start + removed) / CHUNK) + 1)
      const part = linesFrom(from, end)
      const offset = start - from * CHUNK
      for (let i = 0; i < added.length; i++) part[offset + i] = added[i]
      for (let c = from; c < end; c++) chunks[c] = makeChunk(part.slice((c - from) * CHUNK, (c - from + 1) * CHUNK))
      cacheKey = ""
      return
    }
    const tail = linesFrom(from)
    const offset = start - from * CHUNK
    rechunk(from, tail.slice(0, offset).concat(added, tail.slice(offset + removed)))
  }

  function fold(text: string): string {
    const lower = text.toLowerCase()
    if (lower.length === text.length) return lower
    let out = ""
    for (const c of text) {
      const l = c.toLowerCase()
      out += l.length === c.length ? l : c
    }
    return out
  }

  function hay(chunk: Chunk, matchCase: boolean): string {
    if (matchCase) return chunk.text
    if (chunk.lower === undefined) chunk.lower = fold(chunk.text)
    return chunk.lower
  }

  function countIn(chunk: Chunk, needle: string, matchCase: boolean): number {
    if (!needle) return 0
    const text = hay(chunk, matchCase)
    let n = 0
    for (let k = text.indexOf(needle); k >= 0; k = text.indexOf(needle, k + needle.length)) n++
    return n
  }

  function needleOf(query: string, matchCase: boolean): string {
    if (/[\n\t]/.test(query)) return ""
    return matchCase ? query : fold(query)
  }

  function locate(chunkIndex: number, offset: number, length: number): Omit<EngineReply, "id" | "type"> {
    const chunk = chunks[chunkIndex]
    const starts = chunk.starts
    let lo = 0
    let hi = chunk.rows - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (starts[mid] <= offset) lo = mid
      else hi = mid - 1
    }
    const rowStart = starts[lo]
    let cell = 0
    let cellStart = rowStart
    for (let k = rowStart; k < offset; k++) {
      if (chunk.text.charCodeAt(k) === 9) {
        cell++
        cellStart = k + 1
      }
    }
    return { row: chunkIndex * CHUNK + lo, cell, start: offset - cellStart, end: offset - cellStart + length, revision }
  }

  async function count(id: number, query: string, matchCase: boolean) {
    const needle = needleOf(query, matchCase)
    const key = needle + "\u0000" + matchCase + "\u0000" + revision
    if (!needle) {
      post({ id, type: "done", count: 0, scanned: total, total, revision })
      return
    }
    if (key === cacheKey) {
      post({ id, type: "done", count: counts.reduce((a, b) => a + b, 0), scanned: total, total, revision })
      return
    }
    const next: number[] = []
    let found = 0
    let last = Date.now()
    for (let c = 0; c < chunks.length; c++) {
      const n = countIn(chunks[c], needle, matchCase)
      next.push(n)
      found += n
      if (Date.now() - last > 16) {
        paused.add(id)
        post({ id, type: "progress", count: found, scanned: Math.min(total, (c + 1) * CHUNK), total, revision })
        await new Promise((r) => setTimeout(r, 0))
        if (!paused.delete(id)) return
        last = Date.now()
      }
    }
    counts = next
    cacheKey = key
    post({ id, type: "done", count: found, scanned: total, total, revision })
  }

  function ensureCounts(query: string, matchCase: boolean) {
    const needle = needleOf(query, matchCase)
    const key = needle + "\u0000" + matchCase + "\u0000" + revision
    if (key !== cacheKey) {
      counts = chunks.map((chunk) => countIn(chunk, needle, matchCase))
      cacheKey = key
    }
    return needle
  }

  function at(id: number, query: string, matchCase: boolean, n: number) {
    const needle = ensureCounts(query, matchCase)
    let c = 0
    while (c < chunks.length && n >= counts[c]) n -= counts[c++]
    if (c >= chunks.length || !needle) return post({ id, type: "match" })
    const text = hay(chunks[c], matchCase)
    let k = text.indexOf(needle)
    for (; n > 0 && k >= 0; n--) k = text.indexOf(needle, k + needle.length)
    if (k < 0) return post({ id, type: "match" })
    post({ id, type: "match", ...locate(c, k, needle.length) })
  }

  function atRow(id: number, query: string, matchCase: boolean, row: number) {
    const needle = ensureCounts(query, matchCase)
    let index = 0
    row = Math.max(0, row)
    const c = row >= total ? chunks.length : Math.floor(row / CHUNK)
    for (let j = 0; j < c; j++) index += counts[j]
    if (c < chunks.length && needle) {
      const chunk = chunks[c]
      const from = chunk.starts[row - c * CHUNK]
      const text = hay(chunk, matchCase)
      for (let k = text.indexOf(needle); k >= 0 && k < from; k = text.indexOf(needle, k + needle.length)) index++
    }
    post({ id, type: "index", index, revision })
  }

  return function receive(msg: EngineMessage) {
    switch (msg.type) {
      case "load":
        revision = msg.revision ?? revision + 1
        rechunk(0, msg.lines ?? [])
        break
      case "splice":
        revision = msg.revision ?? revision + 1
        splice(msg.start ?? 0, msg.removed ?? 0, msg.lines ?? [])
        break
      case "count":
        void count(msg.id!, msg.query ?? "", !!msg.matchCase)
        break
      case "at":
        at(msg.id!, msg.query ?? "", !!msg.matchCase, msg.n ?? 0)
        break
      case "atRow":
        atRow(msg.id!, msg.query ?? "", !!msg.matchCase, msg.row ?? 0)
        break
      case "cancel":
        paused.delete(msg.id!)
        break
    }
  }
}
