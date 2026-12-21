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
  // A row limit alone can make join() exceed the engine's string length limit.
  const MAX_CHARS = 8 * 1024 * 1024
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
    return {
      text: part.join("\n"),
      lower: undefined,
      starts,
      rows: part.length,
    }
  }

  function makeChunks(lines: string[], size = CHUNK) {
    const parts: Chunk[] = []
    function split(start: number, end: number) {
      let chars = end - start - 1
      for (let i = start; i < end; i++) {
        chars += lines[i].length
        if (chars > MAX_CHARS && end - start > 1) {
          const mid = start + Math.floor((end - start) / 2)
          split(start, mid)
          split(mid, end)
          return
        }
      }
      parts.push(makeChunk(lines.slice(start, end)))
    }
    for (let i = 0; i < lines.length; i += size)
      split(i, Math.min(i + size, lines.length))
    return parts
  }

  function splice(start: number, removed: number, added: string[]) {
    let first = 0
    while (first < chunks.length && start >= chunks[first].rows)
      start -= chunks[first++].rows
    const append = first === chunks.length
    if (append && first && chunks[first - 1].rows < CHUNK)
      start = chunks[--first].rows
    let last = first
    let end = start + removed
    while (last < chunks.length && end > chunks[last].rows)
      end -= chunks[last++].rows
    const left = chunks[first]?.text.split("\n") ?? []
    const right = last === first ? left : (chunks[last]?.text.split("\n") ?? [])
    const lines = left.slice(0, start).concat(added, right.slice(end))
    // Fill the tail on append. Split other edits evenly so repeated prepends don't leave tiny chunks.
    const count = Math.max(1, Math.ceil(lines.length / CHUNK))
    const size = append ? CHUNK : Math.ceil(lines.length / count)
    chunks = chunks
      .slice(0, first)
      .concat(makeChunks(lines, size), chunks.slice(last + 1))
    total += added.length - removed
    cacheKey = ""
  }

  function fold(text: string): string {
    const lower = text.toLowerCase()
    if (lower.length === text.length) return lower
    let out = ""
    let offset = 0
    for (const c of text) {
      const size = c.toLowerCase().length
      // Keep context-sensitive forms like final sigma when another row expands.
      out += size === c.length ? lower.slice(offset, offset + size) : c
      offset += size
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
    for (
      let k = text.indexOf(needle);
      k >= 0;
      k = text.indexOf(needle, k + needle.length)
    )
      n++
    return n
  }

  function needleOf(query: string, matchCase: boolean): string {
    if (/[\n\t]/.test(query)) return ""
    return matchCase ? query : fold(query)
  }

  function locate(
    chunk: Chunk,
    first: number,
    offset: number,
    length: number,
  ): Omit<EngineReply, "id" | "type"> {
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
    return {
      row: first + lo,
      cell,
      start: offset - cellStart,
      end: offset - cellStart + length,
      revision,
    }
  }

  async function count(id: number, query: string, matchCase: boolean) {
    const needle = needleOf(query, matchCase)
    const key = needle + "\u0000" + matchCase
    if (!needle) {
      post({ id, type: "done", count: 0, scanned: total, total, revision })
      return
    }
    if (key === cacheKey) {
      post({
        id,
        type: "done",
        count: counts.reduce((a, b) => a + b, 0),
        scanned: total,
        total,
        revision,
      })
      return
    }
    const snapshot = chunks
    const version = revision
    const rows = total
    let next: number[] = []
    let found = 0
    let scanned = 0
    let last = Date.now()
    for (const chunk of snapshot) {
      const n = countIn(chunk, needle, matchCase)
      scanned += chunk.rows
      next.push(n)
      found += n
      if (Date.now() - last > 16) {
        paused.add(id)
        post({
          id,
          type: "progress",
          count: found,
          scanned,
          total: rows,
          revision: version,
        })
        await new Promise((r) => setTimeout(r, 0))
        if (!paused.delete(id)) return
        last = Date.now()
      }
    }
    // Reconcile once, even if every yield brought another edit.
    if (snapshot !== chunks) {
      const known = new Map(snapshot.map((chunk, i) => [chunk, next[i]]))
      next = chunks.map(
        (chunk) => known.get(chunk) ?? countIn(chunk, needle, matchCase),
      )
      found = next.reduce((a, b) => a + b, 0)
    }
    counts = next
    cacheKey = key
    post({ id, type: "done", count: found, scanned: total, total, revision })
  }

  function ensureCounts(query: string, matchCase: boolean) {
    const needle = needleOf(query, matchCase)
    const key = needle + "\u0000" + matchCase
    if (key !== cacheKey) {
      counts = chunks.map((chunk) => countIn(chunk, needle, matchCase))
      cacheKey = key
    }
    return needle
  }

  function at(id: number, query: string, matchCase: boolean, n: number) {
    const needle = ensureCounts(query, matchCase)
    let c = 0
    let first = 0
    while (c < chunks.length && n >= counts[c]) {
      first += chunks[c].rows
      n -= counts[c++]
    }
    if (c >= chunks.length || !needle) return post({ id, type: "match" })
    const text = hay(chunks[c], matchCase)
    let k = text.indexOf(needle)
    for (; n > 0 && k >= 0; n--) k = text.indexOf(needle, k + needle.length)
    if (k < 0) return post({ id, type: "match" })
    post({ id, type: "match", ...locate(chunks[c], first, k, needle.length) })
  }

  function atRow(id: number, query: string, matchCase: boolean, row: number) {
    const needle = ensureCounts(query, matchCase)
    let index = 0
    row = Math.max(0, row)
    let c = 0
    while (c < chunks.length && row >= chunks[c].rows) {
      row -= chunks[c].rows
      index += counts[c++]
    }
    if (c < chunks.length && needle) {
      const chunk = chunks[c]
      const from = chunk.starts[row]
      const text = hay(chunk, matchCase)
      for (
        let k = text.indexOf(needle);
        k >= 0 && k < from;
        k = text.indexOf(needle, k + needle.length)
      )
        index++
    }
    post({ id, type: "index", index, revision })
  }

  return function receive(msg: EngineMessage) {
    switch (msg.type) {
      case "load":
        revision = msg.revision ?? revision + 1
        chunks = makeChunks(msg.lines ?? [])
        total = msg.lines?.length ?? 0
        cacheKey = ""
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
