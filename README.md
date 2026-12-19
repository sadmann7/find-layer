# find-layer

Makes the browser's own Cmd+F or Ctrl+F work on content a page doesn't fully render: virtual lists and grids, chat logs, data tables, canvas apps. It works with any virtualizer and any framework.

A virtual list draws only the rows in view, so the find bar can't see the rest. find-layer keeps every row's text in the page, in reading order, inside `hidden="until-found"` blocks the browser can search and reveal. Your virtualizer keeps drawing the row chrome (backgrounds, icons, buttons) under it. Find then counts, steps, wraps, highlights and follows text-fragment links (`#:~:text=`) across all rows, with the browser's own UI.

```
┌ scroll element ─────────────────────────────┐
│  .fl-layer   all text, one node per 100 rows  │  ← find searches this, z-index 1
│  ─────────   rows in view cut into cells      │
│  your list   chrome for the rows in view      │  ← drawn under the text
└──────────────────────────────────────────────┘
```

The one rule it's built around: **never move or replace a text node.** The find bar's current match is a live range on a text node. Moving that node, even with `moveBefore()`, collapses the range, and the next Enter jumps to the wrong place. find-layer only cuts text nodes (`splitText`), joins them (`normalize`) and edits them in place (`replaceData`), which all keep the range.

- [Install](#install)
- [Quick start](#quick-start)
- [API](#api)
- [Adapters](#adapters)
- [App search](#app-search)
- [Browser support](#browser-support)
- [Performance](#performance)
- [Known limits](#known-limits)
- [Screen readers](#screen-readers)
- [Platform asks](#platform-asks)
- [Test page and tests](#test-page-and-tests)
- [Name](#name)

## Install

Copy this prompt into your agent, or [choose a framework](https://find-layer.vercel.app/docs#install).

```text
Set up find-layer in this plain JavaScript project. No framework is required.

1. Install find-layer with the project's package manager. If a policy blocks it, stop and ask me without changing the policy.
2. Add "Before using find-layer, read node_modules/find-layer/docs/llms.txt" to AGENTS.md and read it now.
3. Make the list searchable. Use find-layer/tanstack-virtual for TanStack Virtual, find-layer/virtua for virtua, find-layer/react-window for react-window 2, or find-layer for a custom list.
4. Open the page. Press Cmd+F or Ctrl+F and search for text unique to a row far offscreen. Check that the browser's Find bar counts it and scrolls to it.
```

Or install it yourself: `npm install find-layer`

No runtime dependencies. The adapters import nothing from the virtualizers, not even types; they read the instance you pass in. React, Vue, Svelte, Solid, Angular, and `@lit-labs/virtualizer` are optional peers. Each framework entry imports only its own framework. The package is ESM only and needs Node 20.19+ wherever it's imported on the server.

## Quick start

A React list of orders with TanStack Virtual, three columns, rows that load after mount, striped rows and a grid for screen readers. The same component is typechecked and rendered by the repo's tests (`test/types/quickstart.tsx`).

```tsx
import { useEffect, useRef, useState } from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import { useTanstackTextLayer } from "find-layer/react"

interface Order {
  id: string
  customer: string
  note: string
}

const COLUMNS = "130px 110px minmax(0, 1fr)"
const ROW_HEIGHT = 28

export function Orders({ load }: { load: () => Promise<Order[]> }) {
  const [rows, setRows] = useState<Order[]>([])
  useEffect(() => {
    load().then(setRows)
  }, [load])

  const scrollRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
  })
  useTanstackTextLayer(virtualizer, {
    containerRef: innerRef,
    getText: (i) => [rows[i].id, rows[i].customer, rows[i].note],
    rowHeight: ROW_HEIGHT,
    columns: COLUMNS,
    ariaHidden: true,
  })

  return (
    <div ref={scrollRef} className="orders" role="grid" aria-label="Orders" aria-rowcount={rows.length}>
      <div ref={innerRef} style={{ position: "relative", height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index]
          return (
            <div
              key={item.key}
              role="row"
              aria-rowindex={item.index + 1}
              aria-label={`Order ${item.index + 1}`}
              className={item.index % 2 ? "order odd" : "order"}
              style={{ transform: `translateY(${item.start}px)` }}
            >
              <div role="gridcell" aria-label={row.id} />
              <div role="gridcell" aria-label={row.customer} />
              <div role="gridcell" aria-label={row.note} />
            </div>
          )
        })}
      </div>
    </div>
  )
}
```

```css
.orders { height: 480px; overflow: auto; font: 14px system-ui, sans-serif; color: #111; }
.order { position: absolute; top: 0; left: 0; width: 100%; height: 28px; display: grid; grid-template-columns: 130px 110px minmax(0, 1fr); }
.order.odd { background: #f3f4f6; }
.order > div { padding: 0 8px; border-right: 1px solid #e5e7eb; }
.fl-group { padding-left: 8px; }
```

What each part does:

- **The rows draw no text.** The layer holds the text people see and find searches, so text in the rows would be found twice. The rows draw backgrounds, borders, icons and buttons. The layer has `z-index: 1` and `pointer-events: none`, so the text paints over row backgrounds and clicks reach the rows. Give anything that must cover the text, such as a sticky header inside the scroll element, a higher `z-index`.
- **`columns` decides where cells sit and how many there are.** Use the same `grid-template-columns` value as the rows, or each cell's left edge in pixels. Without it, cells are spread evenly.
- **Font and padding go on the layer.** Set the font and color on `.fl-layer` (or a parent), and the rows' cell padding as `padding-left` on `.fl-group`. `rowHeight` sets the line height.
- **Screen readers read the rows, not the layer.** `ariaHidden: true` hides the layer from assistive technology; find still searches it. Each cell carries its text as `aria-label`, which find doesn't search, and each row has a short `aria-label` so its name isn't built from all of its cells. See [Screen readers](#screen-readers).
- **Data can arrive later.** Start with an empty array; the hook follows `count` and reads the latest `getText`. For edits after that, call `layer.update(i)`, `insert` or `remove` on the layer the hook returns.

Without a framework or virtualizer, rows of one height:

```ts
import { createTextLayer } from "find-layer"

const layer = createTextLayer({
  container: track,           // the element sized to the whole list
  scrollElement: scroller,    // the element that scrolls, or window
  count: rows.length,
  getText: (i) => [rows[i].id, rows[i].customer, rows[i].note],
  rowHeight: 28,
  columns: "130px 110px minmax(0, 1fr)",
})

// The data changed:
layer.update(42)              // one row's text
layer.insert(0, 3)            // three rows at the top
layer.remove(10, 2)
layer.setCount(rows.length)   // a growing log
```

With TanStack Virtual and no React, `createTanstackTextLayer(virtualizer, { container: inner, getText, rowHeight, columns })` from `find-layer/tanstack-virtual` returns `{ layer, refresh, destroy }`. Create it after the virtualizer has its scroll element.

## API

### `createTextLayer(options): TextLayer`

| Option | | |
|---|---|---|
| `container` | `HTMLElement` | The element whose top edge is row 0's top edge, such as a virtualizer's inner element. The layer is appended to it. It can also be the scroll element itself, as with react-window. |
| `scrollElement` | `HTMLElement \| Window` | What scrolls. |
| `count` | `number` | Row count. |
| `getText` | `(i) => string \| string[]` | A row's text: one string, or one per cell. Tabs and newlines inside a cell become spaces. |
| `rowHeight` | `number` | Every row's height, when rows share one. The fastest mode. |
| `getRowStart`, `getRowSize` | `(i) => number` | Row positions, for rows of different heights. |
| `columns` | `string \| number[]` | Where cells sit: a `grid-template-columns` value, or each cell's left edge in pixels. |
| `scrollToRow` | `(i) => void` | Scrolls a row into view, such as `virtualizer.scrollToIndex`. Used when a revealed selection stays off screen. Defaults to centering the row in `scrollElement`. Adapters use the virtualizer's scroll method unless you override it. |
| `onReveal` | `({ row, groupStart, groupCount }) => void` | Find or a text fragment revealed a row. `row` is `undefined` in Chrome, which doesn't say which row matched (it scrolls there itself). |
| `groupSize` | `number` | Rows per hidden block. Default 100. Appends fill the last block and then start new ones; a large insert inside a block is rebuilt into blocks of this size once the block is hidden and holds neither the find bar's current match nor the selection. |
| `searchable` | `boolean[]` | Which cells go in the layer, by position, such as `[false, true, true]` to leave an ID column out. All by default. Cells left out aren't in the layer at all: the rows must draw them, and the browser's find can't find them. The remaining cells keep their columns. `select()` still takes the full cell index. Less text makes Chrome's first search and count faster, see [Performance](#performance). |
| `overscan` | `number` | Rows beyond the view to cut into cells. Default 3. |
| `split` | `"view" \| "all"` | Which rows are cut into cells: only the rows in view (default), or every row once, when the layer is built. `"all"` costs more memory and build time but makes no text changes while scrolling. See [Performance](#performance). |
| `merge` | `"lazy" \| "eager" \| "never"` | When rows cut into cells are joined back into one text node, with `split: "view"`. Default `"lazy"`. |
| `maxSplitRows` | `number` | How many rows may stay cut before lazy merging starts. Default 1500. |
| `injectStyles` | `boolean` | Adds the base CSS to the document or shadow root. Default true. The CSS is also exported as `textLayerCss`. |
| `ariaHidden` | `boolean` | Hides the layer from screen readers, for lists whose rows label their own cells. Find still searches it. Default false. See [Screen readers](#screen-readers). |

| Method | |
|---|---|
| `sync()` | Re-reads the scroll position. Runs on scroll by itself. |
| `measure()` | Re-reads row positions and column edges, after row heights change. |
| `update(i)` | Row `i`'s text changed. Only the changed characters are replaced, so the find bar's current match survives edits elsewhere in the row. |
| `insert(i, n)`, `remove(i, n)` | Rows were inserted or removed. |
| `setCount(n)` | Rows were appended or dropped at the end. |
| `reset(n?)` | Rebuilds every row, after a sort or filter. The find bar loses its place, as it would on any page whose text was replaced. |
| `rowOf(node, offset?)`, `rowOfSelection()` | The row a DOM position belongs to. |
| `select(i, cell, start, end)` | Selects text in a cell. App search uses it so the find bar continues from the app's match. |
| `focusRow(i)` | Moves focus to the block holding a row and keeps the selection. Firefox starts a newly typed find query at the focused element, not at the selection. In Safari the selection moves to the zero-width tab or line break before it, because WebKit's find skips a selection that equals the query and counts from 1 after a caret. |
| `setColumns(columns)` | Changes where cells sit. |
| `stats()` | Groups, shown groups, rows cut into cells, DOM nodes. |
| `reachesHiddenRows` | `false` where `hidden="until-found"` isn't supported, see [Browser support](#browser-support). |
| `destroy()` | Removes the layer and its listeners. |

`supportsUntilFound()` reports whether the browser supports `hidden="until-found"` and `beforematch`.

### How the layout works

Each block of 100 rows is one text node: the rows joined by newlines, cells joined by tabs, inside `<div hidden="until-found">` with `white-space: pre` and `line-height` equal to the row height. Blocks in view are shown. In the rows in view, each tab is cut off into its own text node and an empty inline spacer is placed before it, with `margin-left` set so the next cell starts at its column's edge. A list with one column needs no cuts at all. Rows of different heights get a strut per row instead of a shared line height.

Hidden blocks keep their cuts until idle time merges the oldest back, so a jump costs few DOM changes. See [Performance](#performance).

## Adapters

Each adapter is a few dozen lines that map a virtualizer's positions and scroll call onto the core. Anything with "where does row i start" and "scroll to row i" can feed the core directly.

| Import | For | Notes |
|---|---|---|
| `find-layer/tanstack-virtual` | `@tanstack/virtual-core` 3 (and so `@tanstack/react-virtual`, `vue-virtual`, `solid-virtual`, `svelte-virtual`, `angular-virtual`); tested with virtual-core 3.22 and react-virtual 3.15 | `createTanstackTextLayer(virtualizer, options)`. Takes any virtualizer that fits the `TanstackVirtualizer` type, whatever its element types. Reads `measurementsCache`, honors `scrollMargin`, follows measured sizes through a ResizeObserver on the container. |
| `find-layer/virtua` | virtua 0.56 (React, Vue, Svelte, Solid, Angular) | `createVirtuaTextLayer(handle, options)`. Reads `getItemOffset`/`getItemSize`. Call `layer.measure()` from virtua's `onResize`. |
| `find-layer/react-window` | react-window 2 | `createReactWindowTextLayer(listApi, options)`. The list element is both scroller and container. |
| [`find-layer/lit-virtualizer`](https://find-layer.vercel.app/docs/web-components) | `@lit-labs/virtualizer` 2.1.1 and Lit 3.3.3 | `createLitTextLayer(list, options)`. Pass a positioned, full-height wrapper around `<lit-virtualizer>` as `container`. Call `refresh()` when the item count changes and `destroy()` on disconnect. |
| `find-layer/react` | React 18+ | `useTextLayer`, `useTanstackTextLayer`, `useVirtuaTextLayer`, `useReactWindowTextLayer`. Returns the layer or `null`. |
| [`find-layer/vue`](https://find-layer.vercel.app/docs/vue) | Vue `^3.5.0` | `useTextLayer`, `useTanstackTextLayer`, `useVirtuaTextLayer`. Pass refs or getters. Read the layer with `layer.value`. |
| [`find-layer/svelte`](https://find-layer.vercel.app/docs/svelte) | Svelte `^5.61.0` | `createTextLayer`, `createTanstackTextLayer`, `createVirtuaTextLayer`. Pass getters and the TanStack store. Read the layer with `$layer`. |
| [`find-layer/solid`](https://find-layer.vercel.app/docs/solid) | Solid `^1.9.0` or `^2.0.0` | `createTextLayer`, `createTanstackTextLayer`, `createVirtuaTextLayer`. Read the layer with `layer()`. TanStack Virtual 3.14 uses Solid 1. virtua 0.56 uses Solid 2. |
| [`find-layer/angular`](https://find-layer.vercel.app/docs/angular) | Angular `^22.0.0` | `injectTextLayer`, `injectTanstackTextLayer`, `injectVirtuaTextLayer`. Pass signal queries in a component field initializer. Read the layer with `layer()`. |

Each framework binding builds one layer on mount and destroys it on unmount. It follows the count and reads the latest `getText`. Call `layer.update(i)` after editing a row. Call `insert` or `remove` for middle edits before the binding applies the new count. Change columns with `layer.setColumns` and remount for other options.

The test page keeps `?list=tanstack`, `?list=virtua`, and `?list=react-window`. For the other frameworks use `?list=vue-tanstack` or `?list=vue-virtua`, replacing `vue` with `svelte`, `solid`, or `angular`. Use `?list=shadow` for a plain list in a shadow root and `?list=lit` for a Lit virtualizer in one. Each list defaults to 100,000 rows.

The Linux runs used Chromium 160.0.8195.19 and Firefox 162.0 for match order, a visible match, the first and last rows, a text fragment, and handoff from app search. The lists used Vue 3.5.47, Svelte 5.61.1, Solid 1.9.21 with TanStack and 2.0.5 with virtua, and Angular 22.3.4. The TanStack packages were 3.14.3 for Vue, Svelte, and Solid, and 6.2.3 for Angular. All four used virtua 0.56.0. The new bindings haven’t run on Safari or iOS.

## App search

Some data can't all be in the page: a million rows, records not loaded yet, a canvas. `find-layer/search` adds a search the app owns, over all of it, in a worker.

```ts
import { createAppSearch, createLocalSource, onFindHint } from "find-layer/search"

const source = createLocalSource({ count: rows.length, getText })   // a worker by default
const search = createAppSearch({
  source,
  layer,                                       // optional: selects each match in the text layer
  scrollToRow: (i) => virtualizer.scrollToIndex(i, { align: "center" }),
  onChange: (state) => render(state),          // { query, count, done, scanned, total, index, match, stale }
})

await search.find("tyrell")    // counts in chunks, reporting progress; a new search cancels the old one
await search.next()
search.toParams()                // URLSearchParams { find, match }, for a deep link
await search.goTo(41)            // restores one

rows[7].note = "…"; layer.update(7); source.update(7); search.invalidate()   // marks the count stale, recounts, keeps your place
```

The handoff to the browser's find bar: landing on a match selects it in the text layer, and when Cmd+F or Ctrl+F is pressed, app search selects it again and focuses its block. The find bar then starts at that match and Enter continues from it. Chrome starts from the selection; Firefox starts a newly typed query from the focused element, which is why both are set. Tested in both with the real find bar (the handoff scenario). The app never sees what's typed in the find bar, and should never ask. `onFindHint(document, cb)` tells you when the find bar seems to open (a Cmd+F/Ctrl+F keydown or a reveal), for example to show "Search all 1,000,000 rows" next to your own search field. Pass a shadow root instead of `document` to listen for shortcuts and reveals inside it.

A server can implement the same `SearchSource` contract (`count`, `at`, `indexAtRow`) for data that isn't loaded. The worker ships prebundled inside `find-layer/search` and starts from a blob URL, so bundler settings such as esbuild's `keepNames` don't reach it. Pages whose CSP blocks blob workers can serve `find-layer/search/worker` (a worker script, not a module to import) and pass its URL as `workerUrl`. If the worker fails to start or throws, the searches waiting on it reject with an error, and later searches run on the main thread.

## Browser support

| | Chrome / Edge 102+ | Firefox 139+ | Safari 26.2+ | Older |
|---|---|---|---|---|
| `hidden="until-found"` | yes | yes | yes | no |
| Find reaches rows not in view | yes | yes | yes, with [caveats](docs/safari.md) | no: only the rows in view are findable |
| Scrolls to the match | browser | browser (148+); layer before 148 | layer, from the selection | — |
| Highlight of the current match | yes | yes | yes; 0.1.0 fixes a stray second box on cut rows, [pending the next Mac run](docs/safari.md#third-mac-run) | — |
| Count | exact | capped at 1,000 | capped at 1,000; the "n of m" index is often one off after reveals ([details](docs/safari.md#second-mac-run)) | — |
| Text fragment links | yes | yes for [layers built before load](#known-limits) | yes: lands on the row with the word highlighted | — |

**Dense searches in Firefox 162.** The find bar stops displaying an exact count at 1,000 matches. With 12,500 matches, stepping still works, but even unrelated attribute changes slow down. A jump to new rows can exceed 250 ms, especially right after stepping. Keep DOM changes small and offer [app search](#app-search) for frequent words. Using app search alone, Firefox counted all 12,500 matches and followed the same five steps. The median jump took 33 ms. See the [Firefox repro](docs/platform-asks.md#8-find-matches-shouldnt-slow-every-dom-change).

Where `until-found` is missing, the layer hides groups with plain `hidden`, so find behaves as on any virtual list: it finds the rows in view and nothing else. Nothing breaks and nothing is double-counted. `layer.reachesHiddenRows` is `false` there, so you can offer app search instead.

Tested on Linux: Chromium 160 and Firefox 162 with their real find bars, driven by real keystrokes. Safari 27.0.1 on a Mac, second run (`safari-fixes`, before 0.1.0): one press per match, edits, scrolling away, matches at a row's start, thousands of matches (jumps of 16–34 ms with the bar open), the deep link and all three adapters pass, with columns aligned. A third run against 0.1.0 passed order and the deep link and showed the right "n of m" everywhere. It traced the stray yellow box to the zero-size spacers before cut cells, which are now plain inlines, and found the handoff landing on the right match but counting it as "1 of 3"; the handoff now selects the empty tab before the match so the count starts there. The [next Mac run](safari-checklist.md) checks both ([details](docs/safari.md#third-mac-run)). iOS remains untested.

## Performance

Measured on a shared Linux machine (Chromium 160, Firefox 162) with the real find bar, 100,000 rows of 3 cells unless noted. The 100k numbers are one run each on 2026-12-18, at version 0.1.0; single runs on a shared machine vary by about ±30%, so read them as "about". The bench writes raw data to `results/`, which stays out of git; the bench pages are in `pages/` and the scripts in `bench/`. `DISPLAY=:93 npm run bench` reruns them under an X server such as Xvfb.

### Jumping the list while the find bar holds 12,500 matches

A query that matches one row in eight is the worst case for any page that changes its DOM while find is open: Chrome and Firefox keep a live range per match, and every text change visits all of them ([ask 8](docs/platform-asks.md#8-find-matches-shouldnt-slow-every-dom-change)).

![Jump times with 12,500 matches in the find bar](docs/img/jumps-chart.png)

| Page | Chrome, no search | Chrome, 12,500 matches | Firefox, no search | Firefox, 12,500 matches |
|---|---|---|---|---|
| Plain virtual list, no find support | 19–34 ms | 29–34 ms | 17–49 ms | 16–35 ms |
| **find-layer** (default: cut rows in view, lazy merge) | 30–35 ms | **78–116 ms** | 33–34 ms | **68–82 ms** |
| find-layer, `split: "all"` | 37–48 ms | 49–70 ms | 17–35 ms | 113–447 ms |
| find-layer, `merge: "never"` | 20–36 ms | 100–273 ms | 33–34 ms | 62–79 ms |
| find-layer, `merge: "eager"` | 26–35 ms | 493–958 ms | 29–35 ms | 77–132 ms |
| Research grid (cuts whole blocks, merges on hide; earlier run) | 24–34 ms | 1.7–3.0 s | 21–43 ms | 633–855 ms |
| UI SDK `findable` | 70–164 ms | **13–51 s** | 229–731 ms | **7.9–22 s** |

What made the difference, in order:

1. **Cut only the rows in view**, not whole blocks: from 1.7–3.0 s to about 100 ms in Chrome.
2. **Merge lazily**: cut rows are joined back only past `maxSplitRows`, in idle time, and never within 3 s of a find step or 1 s of a scroll. In Chrome, merging eagerly costs 5–10× more, and never merging costs up to 2–3× more, because the cut rows pile up. In Firefox the three are within about 1.5× of each other.
3. **Edit in place**: `update()` replaces only the changed characters.
4. **Cut in small idle steps**: in Chrome, the rest of a shown block is cut in idle time so find's highlights survive, five rows per step. With a dense query open each cut walks every match range, and the earlier 25-row steps overran the idle deadline. In an interleaved run (three rounds each), Chrome's median jump with the bar open went from 91–100 ms to 74–75 ms at 100k rows, and the 95th-percentile frame while scrolling from 33 ms to 17 ms, so no frames drop.

`split: "all"` cuts every row once at build, so scrolling changes no text. Showing blocks and positioning spacers still change attributes, which can be expensive in Firefox with many matches (113–447 ms in this run, 90–110 ms in the review's). It costs 5–20× the build time and 94–245 MB more memory at 100k rows, so it's opt-in.

**Chrome stays slow after the find bar closes.** After Esc, jumps with the default took 87–258 ms, and 69–140 ms with the selection cleared too, against 30–35 ms before searching. Chrome keeps the closed query's match ranges registered until a garbage collection ([ask 8](docs/platform-asks.md#8-find-matches-shouldnt-slow-every-dom-change)), so the cost goes away once one runs. `merge: "eager"` recovers at once (28–37 ms) but costs 493–958 ms per jump while the bar is open. Firefox after Esc: 64–79 ms.

Firefox is slower right after find steps. On the test page, after four Enter presses with `tyrell`, jumps took 0.49–0.59 s (the `many` scenario's limit is 250 ms), and in earlier runs 0.27–0.31 s fifteen seconds later (`split: "all"`: 0.5–0.56 s and 0.20–0.22 s). At 1M rows with `tyrell` (125,000 matches), jumps took 0.4–0.6 s in Chrome and 2.5–3.5 s in Firefox. Most of Firefox's time isn't the layer's: once such a query has been counted, every DOM change anywhere in the page costs time, about 6 ms per attribute change and 17 ms per `splitText`, still 30 s after Esc. The bench page's own row chrome took about 1 s of each jump. Making fewer changes per cut didn't measurably help ([ask 8](docs/platform-asks.md#8-find-matches-shouldnt-slow-every-dom-change)). Use app search for dense queries at that size.

### Build, memory and find latency

| 100,000 rows | Build, Chrome / Firefox | Content process memory | DOM nodes |
|---|---|---|---|
| Plain virtual list | 1–2 ms | 165 MB / 150 MB | 249 |
| **find-layer** | **67 ms / 70 ms** | **177 MB / 172 MB** | **2,495** |
| find-layer, `split: "all"` | 389 ms / 1,513 ms | 271 MB / 417 MB | 402,095 |
| UI SDK `findable` | 739 ms / 1,556 ms | 326 MB / 634 MB | 601,184 |

At 1M rows find-layer builds in 491 ms (Chrome) and 588 ms (Firefox), with 20,525 DOM nodes, 99 MB (Chrome) and 135 MB (Firefox) over the plain list (earlier run).

Typing a 3-match query into the find bar at 100k rows:

- **Chrome** revealed the first match 0.82–0.90 s after the last key, with no long tasks, against 2.7–2.9 s and 3.3 s of long tasks with UI SDK. **Its match count settled after 2.2 s**, against 15.9–16.2 s with UI SDK. (An earlier version of the script stopped watching while the bar was still blank and reported 0.19 s for UI SDK.)
- **Firefox** settled its count in 0.82–0.87 s, against 1.5 s with UI SDK.

At 1M rows Chrome took 10–12 s to reveal the first match and about 20 s to settle the count; Firefox settled its count in 4.6–6.9 s.

**Why Chrome's count takes two seconds.** Chrome lays out every hidden block before it searches ([ask 3](docs/platform-asks.md#3-chrome-searching-hidden-text-shouldnt-need-all-of-it-laid-out)), then walks the text once to the first match and once to count. In a trace at 100k rows the main thread was busy for the whole time: 0.89 s of forced layout (0.39 s of it shaping text) and about 1 s inside find itself; the page's script took almost none. Both grow with the amount of text. CSS doesn't change it: `contain: strict`, kerning and ligatures off, `text-rendering: optimizeSpeed`, other fonts and `nowrap` were all within noise in a layout micro-benchmark (`pages/layout-micro.html`). The tabs between cells are half of Chrome's layout cost, but every invisible replacement tried (zero-width space, U+001F) is ignored by Chrome's find, so a query like `0000003Initech` would match across two cells; tabs stay. What helps is less text: leaving the ID column out with `searchable: [false, true, true]` took Chrome's first match to 0.52 s and its count to 1.5 s at 100k rows, and to 6.9 s and 16.8 s at 1M (Firefox: 0.52 s and 3.7 s).

### App search

The worker keeps the rows once, as joined chunks plus a lowercased copy for case-insensitive search; at 1M rows that's 50–90 MB less content-process memory than keeping a separate array of lines as well (592–601 MB against 676–682 MB in Chrome, 560–580 MB against 629–641 MB in Firefox, with the page's own rows included). At 1M rows, the worker had all rows and the first count 0.87–0.96 s after `createLocalSource`, with the main thread never blocked for more than 36 ms (rows go over in 25,000-row slices). After that, counting `tyrell` (125,000 matches) took 11–43 ms, and going to the 62,500th match 2–16 ms. At 100k rows a first count took 75–165 ms including the load.

## Known limits

- **One row, one line.** A row's text is one line and isn't wrapped. Nothing clips a cell: a cell wider than its column runs under the next one, so make columns wide enough for their text. Cells can't hold rich text. The text is plain, so links and buttons stay in the chrome.
- **The count isn't live.** Chrome doesn't recount after DOM changes; Firefox and Safari cache counts and cap them at 1,000 ([ask 5](#platform-asks)).
- **Large lists.** Chrome's first search at 1M rows lays out all hidden text first: 10–12 s to the first match and about 20 s until the count settles, then under 1.5 s for later queries ([ask 3](#platform-asks)). Keep the text layer under about 200k rows in Chrome, or leave columns out with `searchable`, and offer app search beyond that. The layer doesn't switch to app search by itself: whether a list is "large" depends on its text and its users' browsers, so it's the app's call.
- **Sorting or filtering** replaces the text, so the find bar loses its place, as on any page.
- **Text fragments in Firefox** (`#:~:text=`). Firefox 162 centers the matched text. Create the layer before the load event because Firefox only checks for a match around load. A layer built in a React effect after a lazy import missed the link in Firefox and worked in Chrome ([ask 13](#platform-asks)).
- **Safari text fragments.** The second Mac run at 100k rows landed on row 87,437 with the word highlighted. WebKit keeps static offsets, so an uncut fragment target now retains its text node, with even tab stops and the group's average line height. Unequal columns or row heights can differ from the surrounding grid until the target changes. Use `split: "all"` for exact geometry in those lists. Other WebKit groups are cut in full when they enter the view.
- **`split: "all"` memory.** Every cell becomes its own text node and every cell after the first gets a spacer element: about 5 nodes per 3-cell row. Fine at 100k rows; at 1M rows use the default.
- **Screen readers.** See [Screen readers](#screen-readers): use `ariaHidden` with labeled cells.
- **Firefox finds CSS generated content.** Don't put the row text in `::before`/`::after` in the chrome too.

## Screen readers

The layer is plain text: rows are lines and cells are tabs, so a screen reader reading it on its own runs rows together. In a transcript from Guidepup's Virtual Screen Reader, the end of one row and the start of the next were read as one phrase. A shown block also exposes all of its rows, about 100, while about 20 are on screen. Hidden blocks are never read.

The pattern that reads each shown row once, in order, cell by cell, is the one in the [Quick start](#quick-start):

1. `ariaHidden: true` on the layer, so its text isn't read. Find in page still searches it.
2. `role="grid"`, `aria-label` and `aria-rowcount` on the scroll element; `role="row"` and `aria-rowindex` on each drawn row.
3. `role="gridcell"` with the cell's text as `aria-label` on each cell. Find doesn't search `aria-label`, so nothing is counted twice.
4. A short `aria-label` on each row, such as "Order 3". Without one, the row's name is made of all of its cells, and each value is read again when the row starts and ends.

What a user hears, moving through the grid with the reading cursor (Virtual Screen Reader, Chromium 160 and Firefox 162, checked in `test/unit/screen-reader.test.mjs`):

```
grid, Orders, row count 2000
row, Order 1, row index 1
gridcell, ID-0
gridcell, Customer 0
gridcell, note 0
end of row, Order 1, row index 1
row, Order 2, row index 2
gridcell, ID-1
…
end of grid, Orders, row count 2000
```

Only the rows the virtualizer draws are read, as with any virtual grid; `aria-rowcount` and `aria-rowindex` tell the reader where they are. Chromium's own accessibility tree agrees: with `ariaHidden`, none of the layer's text is exposed.

Trade-off: Firefox's find moves the selection to each match, which is inside the hidden layer; Chrome leaves the selection where it was. Whether VoiceOver or NVDA announce the match in that case is untested, because real VoiceOver and NVDA weren't run.

## Platform asks

What the platform would need for find in page to just work, with a draft report for each in [docs/platform-asks.md](docs/platform-asks.md). Asks 1–9 come from the research behind this library; 10–14 came up while building it. Nothing has been filed.

| # | Ask | Engine |
|---|---|---|
| [1](docs/platform-asks.md#1-movebefore-should-carry-live-ranges-that-move-intact) | `moveBefore()` should keep live ranges in a moved node intact | DOM spec, all |
| [2](docs/platform-asks.md#2-find-in-page-hooks-for-content-that-isnt-in-the-dom) | Find-in-page hooks for content not in the DOM, query-free tier first ([whatwg/html#2858](https://github.com/whatwg/html/issues/2858)) | HTML spec, all |
| [3](docs/platform-asks.md#3-chrome-searching-hidden-text-shouldnt-need-all-of-it-laid-out) | Search hidden text without laying all of it out (11 s at 1M rows) | Chromium |
| [4](docs/platform-asks.md#4-webkit-scroll-to-the-match-after-revealing-it) | Scroll to the match after revealing it ([WebKit 304174](https://bugs.webkit.org/show_bug.cgi?id=304174)) | WebKit |
| [5](docs/platform-asks.md#5-counts-that-follow-the-page) | Counts that follow DOM changes | all |
| [6](docs/platform-asks.md#6-interop-on-whats-findable) | Interop on what's findable (`inert`, generated content) | WebKit, Gecko |
| [7](docs/platform-asks.md#7-search-text-in-every-engine) | `::search-text` in every engine | Gecko, WebKit |
| [8](docs/platform-asks.md#8-find-matches-shouldnt-slow-every-dom-change) | Many matches shouldn't make every DOM change, or every reveal, slow | Chromium, Gecko |
| [9](docs/platform-asks.md#9-webkit-text-fragment-links-shouldnt-freeze-pages-with-many-hidden-blocks) | Text-fragment links shouldn't freeze pages with many hidden blocks | WebKit |
| [10](docs/platform-asks.md#10-chrome-splittext-should-carry-find-highlights) | `splitText()` should carry find highlights to the new node | Chromium |
| [11](docs/platform-asks.md#11-firefox-revealed-until-found-content-with-full-containment-isnt-laid-out) | Revealed `until-found` content with `contain: strict` isn't laid out | Gecko |
| [12](docs/platform-asks.md#12-text-fragment-scrolling-fixed-in-find-layer) | Text fragment scrolling (fixed in find-layer) | No browser change needed |
| [13](docs/platform-asks.md#13-firefox-text-fragments-added-after-load-are-never-matched) | Text fragments should match content added after load | Gecko |
| [14](docs/platform-asks.md#14-webkit-the-find-bars-index-should-follow-the-found-match) | The find bar's index should follow the found match (not reproduced in the third Mac run) | WebKit |

## Test page and tests

`site/` is a public test page. It runs each scenario from the research against the browser's real find bar and records pass or fail per browser: order, wrap and Shift+Enter; a match already on screen; first and last rows; edits under an open find bar; scrolling away; matches at the start of a row; 12,500 matches with a jump-speed check; a deep link; and the handoff from app search to the find bar. It also runs platform checks on load (does `until-found` exist, which DOM operations keep a live range) and writes a Markdown report for a bug report. Pick 10k, 100k or 1M rows; add `?list=tanstack|virtua|react-window` to run it through an adapter, `?list=shadow|lit` for the shadow-root lists, or `?safari=1` for a timed Safari report. Compare the same scenario with `&selfscroll=0` to isolate browser scrolling. `&cells=1` puts each row in one cell, so the layer makes no cuts, and `&split=all` cuts every block at build; comparing them separates the layer's cuts from a browser's own behavior. The [Mac checklist](safari-checklist.md) describes the test.

```sh
npm run build
npx serve site                                         # or any static server
DISPLAY=:99 node test/find/run.mjs chromium 100000     # drives the real find bar through X11
DISPLAY=:99 node test/find/run.mjs firefox 100000 all virtua
DISPLAY=:99 node test/find/run.mjs firefox 100000 order,drawn,edges,deep,handoff svelte-tanstack
npm test                                               # unit tests, headless Chromium and Firefox
```

`test/find/run.mjs` drives the real find bar the way the research did: real key events through XTEST on an X server, screenshots of the whole screen including the find bar, and, in Chrome, the current match found by its `::search-text:current` color. It needs an X server such as Xvfb, Python 3 with libX11 and libXtst (`bench/xkeys.py` calls XTEST through ctypes), and ffmpeg with x11grab on the `PATH`, or at the path in `FFMPEG`. Without a window manager, keys go to the window under the pointer, so the harness parks the pointer inside the browser. `bench/run-find-all.sh` runs every browser, size and list.

## Test results

Real find bars driven by real keystrokes on Linux, Chromium 160.0.8195.19 and Firefox 162.0 (Playwright 1.66 builds). The first seven rows ran on 2026-12-18 after the perf pass; the rest are from earlier runs. `site/recorded.json` holds the earlier verdicts; the test page shows them next to the visitor's own runs.

| Run | Chromium 160 | Firefox 162 |
|---|---|---|
| 100k rows, all 9 scenarios | **9/9 pass** | **8/9 pass**. All five steps in `many` reached the right rows, but jumps took 570–646 ms (limit 250 ms; 492–585 ms in the 0.1.0 run). |
| 100k rows without `navigator.userAgentData`, as on a plain-http origin (`noua=1`): order, drawn, handoff, deep | 4/4 pass | 4/4 pass |
| 100k rows with `ariaHidden` (`ariahidden=1`): order, drawn, handoff, deep | 4/4 pass | 4/4 pass |
| 100k rows with the ID column left out (`searchable=0,1,1`): order, drawn, handoff, deep | 4/4 pass | 4/4 pass |
| TanStack Virtual, virtua and react-window at 100k: order, edits, deep | 3/3 pass each | TanStack 3/3; virtua and react-window: order and edits pass, deep fails ([ask 13](docs/platform-asks.md#13-firefox-text-fragments-added-after-load-are-never-matched)) |
| Columns on screen while scrolling and jumping with 12,500 matches open (`bench/align.mjs`, 157 frames checked for an uncut cell boundary) | no uncut cell on screen in any frame | same |
| README Quick start (React 19, TanStack, rows after 300 ms), 10 loads, no find bar | text complete in 10/10, cells within 0 px of their columns | same |
| 10k rows: order, drawn, edges, many, handoff, deep | 6/6 pass | 6/6 pass |
| 1M rows: order, many, handoff, deep | order and deep pass; many fails (1.0–1.8 s jumps with 125,000 matches); handoff steps right, but the wrap failed while Chrome was still counting | order, handoff and deep pass. The `many` scenario fails with 11–14 s jumps. |
| TanStack Virtual (variable-height path): handoff | pass | not run |
| virtua (React, variable-height path): order, edits, deep | pass | order and edits pass; deep link fails: the layer is created after load ([ask 13](docs/platform-asks.md#13-firefox-text-fragments-added-after-load-are-never-matched)) |
| react-window (React): order, edits, deep, handoff | pass | order, edits and handoff pass; deep link fails, same cause |
| `split: "all"`: order, many, edits, handoff | 4/4 pass | order, edits and handoff pass; many passes 15 s after stepping (0.20–0.22 s), fails right after (0.51–0.56 s) |

Unit tests (`npm test`): 70 pass. In each browser through Playwright they cover range survival, text fragments, scrolling selected matches into view, column alignment (also when rows arrive after an empty start, and with `searchable` leaving cells out), block sizes after bulk appends and large inserts, Blink detection without `userAgentData`, `split: "all"` and degradation without `until-found`. They also exercise the WebKit branch using simulated event ordering and static ranges. Other files check app search's worker under a `keepNames` bundle and when it fails, the React hook with rows that arrive after mount and striped rows, and the screen reader transcript of the recommended grid. Six more cover app search in Node, including random edits across chunk edges, and `test/types` typechecks the README's React code against `@tanstack/react-virtual`.

**Untested:** The current changes in Safari and iOS, Edge and other Chromium browsers, Windows and macOS find bars, real screen readers (VoiceOver, NVDA, JAWS; only Guidepup's Virtual Screen Reader ran), a real plain-http origin (simulated by removing `userAgentData`), find on rows of really different heights (the variable-height path ran with equal heights), right-to-left text, and find opened from a menu or on mobile.

## Name

Working name **find-layer** (free on npm at the time of writing). Alternatives: `findlayer`, `native-find`, `find-in-page`, `textlayer-find`, `until-found`. `findable` is taken.

## License

[MIT](LICENSE)
