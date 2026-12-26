import { checkText, cleanCell } from "../core/row-options"
import type { RowText, TextLayer } from "../core/text-layer"
import { engine, type EngineMessage, type EngineReply } from "./engine"
import { workerSource } from "./worker-source"

export interface SearchMatch {
  row: number
  cell: number
  /** Offset of the match in the cell's text. */
  start: number
  end: number
}

export interface SearchOptions {
  matchCase?: boolean
}

export interface CountProgress {
  count: number
  /** Rows searched so far. */
  scanned: number
  /** Rows the source holds. */
  total: number
  done: boolean
}

/** Where app search looks: rows in a worker, on the main thread, or on a server. */
export interface SearchSource {
  count(
    query: string,
    options: SearchOptions,
    onProgress: (p: CountProgress) => void,
    signal: AbortSignal,
  ): Promise<number>
  /** The nth match, counting from 0 in reading order. */
  at(
    query: string,
    options: SearchOptions,
    n: number,
    signal: AbortSignal,
  ): Promise<SearchMatch | undefined>
  /** How many matches come before `row`. */
  indexAtRow(
    query: string,
    options: SearchOptions,
    row: number,
    signal: AbortSignal,
  ): Promise<number>
  destroy?(): void
}

/** Update this copy of the rows' text in the same task that changes the data. */
export interface LocalSource extends SearchSource {
  update(index: number): void
  insert(index: number, count?: number): void
  remove(index: number, count?: number): void
  reset(count: number): void
}

export interface LocalSourceOptions {
  count: number
  getText: (index: number) => RowText
  /** Run the search on the main thread instead of in a worker. */
  mainThread?: boolean
  /**
   * A worker script that runs `find-layer/search/worker`, for pages whose CSP
   * blocks blob workers. If it can't load, searches run on the main thread. If
   * it throws, pending searches reject first.
   */
  workerUrl?: string | URL
}

function lineOf(text: RowText, index: number) {
  if (typeof text === "string") return cleanCell(text)
  checkText(text, index)
  return text.map(cleanCell).join("\t")
}

/** Searches rows held on the client, in a worker by default. */
export function createLocalSource(options: LocalSourceOptions): LocalSource {
  const { getText } = options
  let count = options.count
  let nextId = 1
  let destroyed = false
  const waiting = new Map<
    number,
    {
      onReply: (reply: EngineReply) => void
      reject: (error: unknown) => void
      sendAgain: () => void
    }
  >()
  const receiveReply = (reply: EngineReply) =>
    waiting.get(reply.id)?.onReply(reply)
  let send: (msg: EngineMessage) => void
  let worker: Worker | undefined
  let blobUrl: string | undefined

  function useMainThread() {
    const receive = engine((reply) => queueMicrotask(() => receiveReply(reply)))
    send = (msg) => receive(msg)
  }

  function stopWorker() {
    if (!worker) return
    // Firefox can retain workers terminated during startup.
    worker.onmessage = null
    worker.onerror = null
    worker.onmessageerror = null
    worker.terminate()
    worker = undefined
  }

  function failWorker(reason?: string) {
    if (!worker) return
    stopWorker()
    useMainThread()
    if (reason) {
      const error = new Error(
        `find-layer: the search worker failed (${reason}); searching on the main thread from now on`,
      )
      // oxlint-disable-next-line unicorn/no-useless-spread -- reject() removes the entry.
      for (const entry of [...waiting.values()]) entry.reject(error)
    }
    if (loading) restart = true
    else load()
    for (const entry of waiting.values()) entry.sendAgain()
  }

  if (!options.mainThread && typeof Worker !== "undefined") {
    try {
      let url = options.workerUrl
      if (!url) {
        if (!workerSource)
          throw new Error("find-layer: built without its worker")
        blobUrl = URL.createObjectURL(
          new Blob([workerSource], { type: "text/javascript" }),
        )
        url = blobUrl
      }
      worker = new Worker(url)
      worker.onmessage = (event: MessageEvent<EngineReply>) =>
        receiveReply(event.data)
      worker.onerror = (event) => {
        event.preventDefault()
        // A script the page can't load, as when a CSP blocks it, has no message.
        failWorker(event.message)
      }
      worker.onmessageerror = () => failWorker("messageerror")
      send = (msg) => worker!.postMessage(msg)
    } catch {
      worker = undefined
      useMainThread()
    }
  } else {
    useMainThread()
  }

  const lines = (from: number, n: number) => {
    // oxlint-disable-next-line unicorn/no-new-array -- Array.from is slower here.
    const out: string[] = new Array(n)
    for (let i = 0; i < n; i++) out[i] = lineOf(getText(from + i), from + i)
    return out
  }

  // Reading a million rows takes the main thread a second or two, so they
  // go over in slices, one task each. Edits only need to reach the prefix
  // already sent. The next slice reads the rest from the updated data.
  const SLICE = 25000
  let loaded = 0
  let loading = false
  let restart = false
  let ready: Promise<void> = Promise.resolve()
  let failure: { error: unknown } | undefined
  const yieldTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
  function load() {
    if (loading) {
      restart = true
      return
    }
    loading = true
    failure = undefined
    ready = (async () => {
      do {
        restart = false
        loaded = Math.min(count, SLICE)
        send({ type: "load", lines: lines(0, loaded) })
        while (loaded < count && !restart) {
          await yieldTask()
          if (destroyed) return
          if (restart || loaded >= count) break
          const n = Math.min(SLICE, count - loaded)
          send({
            type: "splice",
            start: loaded,
            removed: 0,
            lines: lines(loaded, n),
          })
          loaded += n
        }
      } while (restart)
      loading = false
    })().catch((error: unknown) => {
      loading = false
      if (destroyed) return
      if (restart) return load()
      failure = { error }
      for (const [id, entry] of waiting) {
        send({ type: "cancel", id })
        entry.reject(error)
      }
    })
  }
  load()
  async function whenReady(run: () => void) {
    let current: Promise<void>
    do {
      current = ready
      await current
    } while (current !== ready)
    run()
  }
  function edit(start: number, remove: number, add: number) {
    if (restart || (loading && start >= loaded)) return
    const removed = loading ? Math.min(remove, loaded - start) : remove
    send({ type: "splice", start, removed, lines: lines(start, add) })
    loaded += add - removed
  }

  function request<T>(
    msg: EngineMessage,
    signal: AbortSignal,
    onReply: (reply: EngineReply, resolve: (value: T) => void) => void,
  ): Promise<T> {
    if (destroyed)
      return Promise.reject(new DOMException("Destroyed", "AbortError"))
    if (failure && !signal.aborted) return Promise.reject(failure.error)
    const id = nextId++
    return new Promise<T>((resolve, reject) => {
      const finish = () => {
        waiting.delete(id)
        signal.removeEventListener("abort", abort)
      }
      const abort = () => {
        finish()
        send({ type: "cancel", id })
        reject(signal.reason ?? new DOMException("Aborted", "AbortError"))
      }
      if (signal.aborted) return abort()
      signal.addEventListener("abort", abort)
      let dataset: Promise<void> | undefined
      function dispatch() {
        void whenReady(() => {
          if (!waiting.has(id)) return
          dataset = ready
          send({ ...msg, id })
        })
      }
      waiting.set(id, {
        onReply: (reply) => {
          // A count can finish while a replacement dataset is only partly loaded.
          if (dataset !== ready) {
            if (reply.type !== "progress") dispatch()
            return
          }
          onReply(reply, (value) => {
            finish()
            resolve(value)
          })
        },
        reject: (error) => {
          finish()
          reject(error)
        },
        // A request that waits for the rows goes to the main thread by itself.
        sendAgain: () => dataset && dispatch(),
      })
      dispatch()
    })
  }

  return {
    count(query, opts, onProgress, signal) {
      return request<number>(
        { type: "count", query, matchCase: opts.matchCase },
        signal,
        (reply, resolve) => {
          const p = {
            count: reply.count ?? 0,
            scanned: reply.scanned ?? 0,
            total: reply.total ?? count,
            done: reply.type === "done",
          }
          onProgress(p)
          if (p.done) resolve(p.count)
        },
      )
    },
    at(query, opts, n, signal) {
      return request<SearchMatch | undefined>(
        { type: "at", query, matchCase: opts.matchCase, n },
        signal,
        (reply, resolve) =>
          resolve(
            reply.row === undefined
              ? undefined
              : {
                  row: reply.row,
                  cell: reply.cell!,
                  start: reply.start!,
                  end: reply.end!,
                },
          ),
      )
    },
    indexAtRow(query, opts, row, signal) {
      return request<number>(
        { type: "atRow", query, matchCase: opts.matchCase, row },
        signal,
        (reply, resolve) => resolve(reply.index ?? 0),
      )
    },
    update(index) {
      if (destroyed || index < 0 || index >= count) return
      edit(index, 1, 1)
    },
    insert(index, n = 1) {
      if (destroyed) return
      count += n
      edit(index, 0, n)
    },
    remove(index, n = 1) {
      if (destroyed) return
      index = Math.max(0, index)
      n = Math.min(n, count - index)
      if (n <= 0) return
      count -= n
      edit(index, n, 0)
    },
    reset(next) {
      if (destroyed) return
      count = next
      load()
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      const error = new DOMException("Destroyed", "AbortError")
      for (const [id, entry] of waiting) {
        if (!worker) send({ type: "cancel", id })
        entry.reject(error)
      }
      stopWorker()
      if (blobUrl) URL.revokeObjectURL(blobUrl)
    },
  }
}

export interface AppSearchState {
  query: string
  /** Matches counted so far. */
  count: number
  /** Whether counting finished. */
  done: boolean
  /** Rows searched so far, and rows in the source. */
  scanned: number
  total: number
  /** The current match, from 0, or -1 before the first step. */
  index: number
  match: SearchMatch | undefined
  /** The data changed since the count, which stays in place until the recount ends. */
  stale: boolean
}

export interface AppSearchOptions {
  source: SearchSource
  /** Brings a row into view, for example a virtualizer's scrollToIndex. */
  scrollToRow: (index: number) => void | Promise<void>
  /** Selects the match in the text layer, so the browser's find continues from it. */
  layer?: TextLayer
  onChange?: (state: AppSearchState) => void
  matchCase?: boolean
  /** How long to wait after the first uncounted data change before recounting. */
  recountDelay?: number
}

export interface AppSearch {
  readonly state: AppSearchState
  find(query: string): Promise<void>
  /** @deprecated Use find(query) instead. */
  search(query: string): Promise<void>
  next(): Promise<SearchMatch | undefined>
  prev(): Promise<SearchMatch | undefined>
  /** Goes to the nth match, as when restoring a deep link. */
  goTo(index: number): Promise<SearchMatch | undefined>
  /** Tells the search the data changed, so the count is recounted. */
  invalidate(): void
  /** The query and current match, for a deep link. */
  toParams(): URLSearchParams
  clear(): void
  destroy(): void
}

function precedes(a: SearchMatch, b: SearchMatch) {
  return a.cell < b.cell || (a.cell === b.cell && a.start < b.start)
}

const searchOrder = new WeakMap<Document, symbol[]>()

function isFindShortcut(e: KeyboardEvent) {
  return (
    (e.metaKey || e.ctrlKey) && !e.altKey && (e.key === "f" || e.key === "F")
  )
}

/**
 * App search over all of the app's rows, for data the browser's find can't
 * reach. Its count and steps are its own; landing on a match selects it in
 * the text layer, so Cmd+G or Ctrl+G in the browser's find bar continues
 * from there.
 */
export function createAppSearch(options: AppSearchOptions): AppSearch {
  const { source, scrollToRow, layer, onChange, recountDelay = 300 } = options
  const opts: SearchOptions = { matchCase: options.matchCase }
  let controller = new AbortController()
  let navigation: Promise<void> | undefined
  let restoring: SearchMatch | undefined
  let recountTimer: ReturnType<typeof setTimeout> | undefined
  let counting = false
  let edited = false
  const state: AppSearchState = {
    query: "",
    count: 0,
    done: true,
    scanned: 0,
    total: 0,
    index: -1,
    match: undefined,
    stale: false,
  }
  const emit = () => onChange?.({ ...state })
  const doc = layer?.element.ownerDocument
  const target = doc?.defaultView ?? doc
  const id = Symbol()
  const order = (doc && searchOrder.get(doc)) ?? []
  if (doc) searchOrder.set(doc, order)
  function forget() {
    const index = order.indexOf(id)
    if (index !== -1) order.splice(index, 1)
  }
  function handoff(event: Event) {
    const m = state.match
    if (
      !doc ||
      !layer ||
      !m ||
      event.defaultPrevented ||
      !isFindShortcut(event as KeyboardEvent) ||
      order.at(-1) !== id
    )
      return
    layer.select(m.row, m.cell, m.start, m.end)
    layer.focusRow(m.row)
  }

  // Let the editor or grid cancel the shortcut before moving focus.
  target?.addEventListener("keydown", handoff)

  function cancel() {
    clearTimeout(recountTimer)
    recountTimer = undefined
    controller.abort()
    navigation = undefined
    restoring = undefined
    counting = false
    edited = false
  }

  // Edits never postpone or cancel a count, so one finishes however often they come.
  function scheduleRecount() {
    if (counting || !edited) return
    recountTimer ??= setTimeout(
      () => void recount().catch(() => {}),
      recountDelay,
    )
  }

  async function runCount(signal: AbortSignal, run: () => Promise<unknown>) {
    counting = true
    try {
      await run()
    } catch (error) {
      if (!signal.aborted) throw error
    } finally {
      if (!signal.aborted) {
        counting = false
        scheduleRecount()
      }
    }
  }

  async function find(query: string) {
    cancel()
    controller = new AbortController()
    const { signal } = controller
    Object.assign(state, {
      query,
      count: 0,
      done: !query,
      scanned: 0,
      index: -1,
      match: undefined,
      stale: false,
    })
    emit()
    if (!query || signal.aborted) return
    try {
      await runCount(signal, () =>
        source.count(
          query,
          opts,
          (p) => {
            if (signal.aborted) return
            Object.assign(state, {
              count: p.count,
              scanned: p.scanned,
              total: p.total,
              done: p.done,
            })
            emit()
          },
          signal,
        ),
      )
    } catch (error) {
      if (!signal.aborted) {
        state.done = true
        emit()
      }
      throw error
    }
  }

  // Finds the current match again among `count` matches.
  async function locate(
    restore: SearchMatch,
    count: number,
    signal: AbortSignal,
    interrupted: () => boolean,
  ) {
    const { query } = state
    const before = await source.indexAtRow(query, opts, restore.row, signal)
    if (interrupted()) return
    let index = Math.min(before, count - 1)
    let match = await source.at(query, opts, index, signal)
    if (interrupted()) return
    if (
      match?.row === restore.row &&
      index + 1 < count &&
      precedes(match, restore)
    ) {
      let lo = index + 1
      let hi = await source.indexAtRow(query, opts, restore.row + 1, signal)
      if (interrupted()) return
      // Search only this row, keeping the closest occurrence if the cell changed.
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2)
        const candidate = await source.at(query, opts, mid, signal)
        if (interrupted()) return
        if (candidate?.row !== restore.row) break
        const distance =
          Math.abs(candidate.cell - restore.cell) -
          Math.abs(match.cell - restore.cell)
        if (
          distance < 0 ||
          (distance === 0 &&
            Math.abs(candidate.start - restore.start) <
              Math.abs(match.start - restore.start))
        ) {
          match = candidate
          index = mid
        }
        if (
          candidate.cell === restore.cell &&
          candidate.start === restore.start
        )
          break
        if (precedes(candidate, restore)) lo = mid + 1
        else hi = mid
      }
    }
    return { index, match }
  }

  function navigate(target: number | "next" | "prev") {
    const { query } = state
    const { signal } = controller
    if (!query || !(state.count || state.stale) || signal.aborted)
      return Promise.resolve(undefined)
    const result = (navigation ?? Promise.resolve()).then(async () => {
      if (signal.aborted) return
      try {
        let index: number
        if (typeof target === "number") index = target
        else if (state.index >= 0)
          index = state.index + (target === "next" ? 1 : -1)
        else {
          const row = layer?.rowOfSelection()
          const forward = target === "next"
          const before =
            row === undefined
              ? 0
              : await source.indexAtRow(
                  query,
                  opts,
                  row + (forward ? 1 : 0),
                  signal,
                )
          if (signal.aborted) return
          index = forward ? before : before - 1
        }
        const isCounted = index >= 0 && index < state.count
        let match = isCounted
          ? await source.at(query, opts, index, signal)
          : undefined
        if (signal.aborted) return
        if (!match) {
          const count = state.stale
            ? await source.count(query, opts, () => {}, signal)
            : state.count
          if (signal.aborted) return
          state.count = count
          if (!count) return
          if (typeof target === "number")
            index = ((index % count) + count) % count
          else if (index < 0 || index >= count)
            index = target === "next" ? 0 : count - 1
          match = await source.at(query, opts, index, signal)
          if (signal.aborted || !match) return
        }
        Object.assign(state, { index, match })
        restoring = undefined
        if (doc) {
          forget()
          order.push(id)
        }
        emit()
        if (signal.aborted) return match
        await scrollToRow(match.row)
        if (signal.aborted) return
        if (order.at(-1) === id)
          layer?.select(match.row, match.cell, match.start, match.end)
        return match
      } catch (error) {
        if (!signal.aborted) throw error
      }
    })
    navigation = result.then(
      () => {},
      () => {},
    )
    return result
  }

  function recount() {
    const { signal } = controller
    recountTimer = undefined
    return runCount(signal, async () => {
      const fresh = { count: 0, done: true, scanned: 0, total: 0 }
      let place: { index: number; match?: SearchMatch } | undefined
      let pending: Promise<void> | undefined
      const interrupted = () => signal.aborted || pending !== navigation
      // The old count and match stay in place until the new ones are known.
      do {
        pending = navigation
        await pending
        if (interrupted()) continue
        edited = false
        fresh.count = await source.count(
          state.query,
          opts,
          ({ scanned, total }) => Object.assign(fresh, { scanned, total }),
          signal,
        )
        if (interrupted()) continue
        restoring ??= state.match
        place =
          fresh.count && restoring
            ? await locate(restoring, fresh.count, signal, interrupted)
            : { index: -1, match: undefined }
      } while (!signal.aborted && pending !== navigation)
      if (signal.aborted) return
      Object.assign(state, fresh, place, { stale: edited })
      if (!edited) restoring = undefined
      emit()
    })
  }

  return {
    get state() {
      return { ...state }
    },
    find,
    search: find,
    next: () => navigate("next"),
    prev: () => navigate("prev"),
    goTo: navigate,
    invalidate() {
      if (!state.query) return
      state.stale = true
      edited = true
      scheduleRecount()
      emit()
    },
    toParams() {
      const p = new URLSearchParams()
      if (state.query) p.set("find", state.query)
      if (state.index >= 0) p.set("match", String(state.index + 1))
      return p
    },
    clear() {
      cancel()
      if (order.at(-1) === id) order.length = 0
      else forget()
      Object.assign(state, {
        query: "",
        count: 0,
        done: true,
        scanned: 0,
        index: -1,
        match: undefined,
        stale: false,
      })
      emit()
    },
    destroy() {
      cancel()
      forget()
      target?.removeEventListener("keydown", handoff)
      source.destroy?.()
    },
  }
}

/**
 * Calls back when the person seems to start using the browser's find: a
 * Cmd+F or Ctrl+F keydown, or find revealing hidden text. The page never sees
 * the query. Menu and mobile find send no keydown, so this is a hint only.
 */
export function onFindHint(
  target: Document | ShadowRoot,
  callback: (reason: "shortcut" | "reveal") => void,
): () => void {
  const key = (event: Event) => {
    if (isFindShortcut(event as KeyboardEvent)) callback("shortcut")
  }
  const reveal = () => callback("reveal")
  target.addEventListener("keydown", key, true)
  target.addEventListener("beforematch", reveal, true)
  return () => {
    target.removeEventListener("keydown", key, true)
    target.removeEventListener("beforematch", reveal, true)
  }
}
