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
  let chunks: Chunk[] = []
  let lines: string[] = []
  let revision = 0
  let cacheKey = ""
  let counts: number[] = []
  const cancelled = new Set<number>()

  function makeChunk(part: string[]): Chunk {
    const starts = new Int32Array(part.length)
    let at = 0
    for (let i = 0; i < part.length; i++) {
      starts[i] = at
      at += part[i].length + 1
    }
    return { text: part.join("\n"), lower: undefined, starts, rows: part.length }
  }

  function rebuild() {
    chunks = []
    for (let i = 0; i < lines.length; i += CHUNK) chunks.push(makeChunk(lines.slice(i, i + CHUNK)))
    cacheKey = ""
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
    const text = hay(chunk, matchCase)
    let n = 0
    for (let k = text.indexOf(needle); k >= 0; k = text.indexOf(needle, k + needle.length)) n++
    return n
  }

  function needleOf(query: string, matchCase: boolean): string {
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
      post({ id, type: "done", count: 0, scanned: lines.length, total: lines.length, revision })
      return
    }
    if (key === cacheKey) {
      post({ id, type: "done", count: counts.reduce((a, b) => a + b, 0), scanned: lines.length, total: lines.length, revision })
      return
    }
    const next: number[] = []
    let total = 0
    let last = Date.now()
    for (let c = 0; c < chunks.length; c++) {
      if (cancelled.has(id)) return
      const n = countIn(chunks[c], needle, matchCase)
      next.push(n)
      total += n
      if (Date.now() - last > 16) {
        post({ id, type: "progress", count: total, scanned: Math.min(lines.length, (c + 1) * CHUNK), total: lines.length, revision })
        await new Promise((r) => setTimeout(r, 0))
        last = Date.now()
      }
    }
    counts = next
    cacheKey = key
    post({ id, type: "done", count: total, scanned: lines.length, total: lines.length, revision })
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
    const c = Math.min(chunks.length, Math.floor(row / CHUNK))
    for (let j = 0; j < c; j++) index += counts[j]
    if (c < chunks.length && needle) {
      const chunk = chunks[c]
      const from = chunk.starts[Math.min(chunk.rows - 1, row - c * CHUNK)]
      const text = hay(chunk, matchCase)
      for (let k = text.indexOf(needle); k >= 0 && k < from; k = text.indexOf(needle, k + needle.length)) index++
    }
    post({ id, type: "index", index, revision })
  }

  return function receive(msg: EngineMessage) {
    switch (msg.type) {
      case "load":
        lines = msg.lines ?? []
        revision = msg.revision ?? revision + 1
        rebuild()
        break
      case "splice": {
        lines.splice(msg.start ?? 0, msg.removed ?? 0, ...(msg.lines ?? []))
        revision = msg.revision ?? revision + 1
        const from = Math.floor((msg.start ?? 0) / CHUNK)
        if ((msg.removed ?? 0) === (msg.lines?.length ?? 0)) {
          const end = Math.floor(((msg.start ?? 0) + (msg.removed ?? 0)) / CHUNK)
          for (let c = from; c <= end && c < chunks.length; c++) chunks[c] = makeChunk(lines.slice(c * CHUNK, (c + 1) * CHUNK))
          cacheKey = ""
        } else {
          chunks.length = from
          for (let i = from * CHUNK; i < lines.length; i += CHUNK) chunks.push(makeChunk(lines.slice(i, i + CHUNK)))
          cacheKey = ""
        }
        break
      }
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
        cancelled.add(msg.id!)
        break
    }
  }
}
