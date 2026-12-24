# find-layer

## 0.6.2

### Patch Changes

- 50c33b2: Make many scattered inserts and removals fast. Edits made in the same task now share one layout update, so cells of rows that come into view are cut in a microtask, or as soon as the layer is read.
- e21e3a5: Copy the right messages from a chat when a drag starts or ends on an author name or in the empty space around a bubble. It used to select other messages, or only the names. A drag released outside the chat now stops at the last message in view, instead of also selecting every message above or below it. Names are left out of a selection that crosses messages. Copied messages are now always on separate lines in Chromium.
- 95807cf: Copy only the messages up to the edge of the chat when a drag is released outside it while it's still scrolling. If the release came just before the newly reached messages were drawn, the selection could run on past the end of the chat and copy every later message.
- 74ec81a: Close large lists without a pause in Safari when rows have different heights or the page is zoomed, even when the container is removed before `destroy()`.
- 887a2c3: Jump and scroll quickly in Firefox while Find has thousands of matches open. The layer now keeps its blocks of rows in small shadow roots there, except in lists with `selectable`, one row per block or wrapped text. Inherited styles and padding on `.fl-group` still apply in Firefox, but its other styles, `::selection` colors and selectors for elements inside a block no longer reach the text, and `layer.element.textContent` is empty.
- 00b6084: Keep columns in line after Find on Page jumps to a hidden row on iPhone, and after a text-fragment link opens one in Safari. Columns of different widths moved out of place for as long as the found rows stayed in view. In Safari, a list with 100,000 searchable cells now takes about 50 MB more memory and pauses for about half a second once after it loads. Larger lists keep the old spacing.
- 20d819b: Keep Find on the right line after a TanStack Virtual list with measured rows changes. When new rows brought the list back to its old height at once, the lines at the end could sit a few pixels off until the next change.
- ddc3129: Keep text on its rows in TanStack Virtual lists when measured heights change but the total height doesn't. The React, Vue, Svelte, Solid and Angular bindings do this whenever they update; with the plain adapter, call `refresh()`.
- 49b4a00: Show new rows in lists that drop as many as they add, such as a log with a size limit. The React hooks and the Vue, Svelte, Solid and Angular bindings no longer leave the newest end blank.
- 50c33b2: Stop the layer from making a list jump when rows are added or removed. The browser could keep its place by the layer's copy of the text instead of the app's own rows.
- 3f91d45: Copy every row after Ctrl+A or Cmd+A in a list with `mouseSelection`, along with the page's text around it. Rows out of view were left out before, and so were rows in a selection that started or ended outside the list.
- 76e5409: Keep columns lined up when the first row has fewer cells than the rest, such as a group header or a row that's still loading. Every row's cells used to run together. `searchable` also leaves out the right cells in these lists.
- ae15c88: Land on every match when stepping with Find on Page on iPhone in chats that are scaled close to 1, such as `transform: scale(.99)`. Row heights were off by a pixel there, which stopped Find on the way to the match.

## 0.6.1

### Patch Changes

- f668d3d: A wrapped list goes where the app scrolls it right after a Find jump, and stays there. For a second after each jump, `wrapText` scrolled back to the match whenever a row changed height, so a “Latest” button could need two clicks while a reply streamed.
- a645da2: Keep columns in line when a list's font changes. After a responsive font size, a font class or `measure()`, the text in the second and later columns stayed where the old font put it, so Find's highlight sat beside the word. The layer now measures those columns again as soon as the font changes, with or without a resize.
- 51be8a4: Keep memory low while a Markdown reply streams. `wrapText` copied the whole message on every `update`, and Firefox could hold about a gigabyte of those copies after a long reply. It now copies only the parts that changed.
- bbe477e: Keep app search in step with a live log. `next()` at the last match went back to the top while rows kept arriving, because every `invalidate()` put the recount off again. The count now refreshes at least once per `recountDelay`, one count at a time, and a step that would wrap counts again first. During a recount, `state.count`, `index` and `match` keep their last values and `stale` stays `true`, instead of dropping to zero and coming back.
- aac57c9: Screen readers hear every message a wrapped TanStack Virtual chat draws, and only those. In Chromium, an `ariaHidden` layer stays hidden from them after app search continues in the browser’s Find.
  
  If you copied the list or grid example, keep `ariaHidden: true` and the item or cell labels. Replace the old `::before` rule with the [label CSS](https://find-layer.vercel.app/docs/react#label-rows-and-cells) so NVDA reads the values in Chrome. Firefox still counts each match once.
- e2cd386: Scroll wide grids faster. Rows with more than 20 columns now go in smaller hidden blocks by default, because the browser lays out a whole block when one of its rows comes into view. Pass `groupSize` to choose the size yourself.

## 0.6.0

### Minor Changes

- 732d835: Add `wrapText` from `find-layer/wrap`, so Find highlights the right words in chats, transcripts and logs whose text wraps. Pass it as the `wrap` option instead of `groupSize: 1` when messages have line breaks or Markdown.

### Patch Changes

- e8eccce: Keep app search working when a batch of long rows would exceed the browser’s string length limit.
- 9942b66: Keep the text layer in sync when an append creates many groups at once.
- 0c08d03: Report a failed row load to pending searches and let the next reset recover. A retried recount keeps the current match.
- 1b260ad: Fix a crash when a React list loads more rows and its height callbacks read from state.
- 44eda54: Release search callbacks when Firefox stops a worker during startup.
- 03ea5c4: Keep every cell in its own column in right-to-left lists. In left-to-right lists, neighboring Arabic or Hebrew cells no longer swap places in Firefox and Safari. Text that `update()` changes to Arabic or Hebrew is no longer drawn backwards in Firefox.
- 5044497: Lists inside an element with CSS `zoom` or `transform: scale()` keep the rows in view in place after scrolling. They went blank before.
- 7ad49c7: Keep scrolling smooth in lists with wrapping rows after Find closes in Chromium. If you scrolled away from the match and then pressed Escape, each frame could take a quarter of a second or more at 10,000 rows.
- 9a0ed59: The last app search you stepped through hands its match to the browser, even while it scrolls. Destroying that search hands control back to the previous one. The handoff skips Cmd+F and Ctrl+F when a handler calls `preventDefault()` or `stopPropagation()`.
- a6da56c: Keep app search loading while rows are appended, updated or removed.
- ff77a5e: Wait for the replacement data when a local search overlaps a reset.
- 0f533a9: Keep the match in view in Firefox when its row is taller than the list.
- d2a8806: Reduce pauses in Safari when removing thousands of groups, resetting a list or calling `destroy()` before removing its container. In Safari 26.4 and later, fixed-height lists that stay at standard zoom with whole-pixel rows and integer pixel density close faster even when the container goes first, but custom group margins can shift Find highlights.
- 8492484: Open, scroll and edit wrapping lists faster in Safari. The hidden wrapper that groups their rows in Chromium and Firefox now applies in Safari too, so the same advice on row selectors does: use `.fl-layer .fl-group`, and mark rows yourself instead of using `:nth-child()`.
- 47a8990: Include offscreen messages in the browser’s native copy when a selection spans wrapped rows.

## 0.5.0

### Minor Changes

- f25b142: Add `cellPadding` so text and Find highlights line up with padded cells. Leaving out leading columns with `searchable` no longer makes the list scroll sideways.
- 0085b0f: Let people select a list's text with the mouse and copy it, including rows that scrolled out of view. Import `mouseSelection` from `find-layer/mouse-selection` and pass it as `selectable`. Apps that don't import it don't load its code.

### Patch Changes

- 2acddc9: Highlight the first match every time when a typed query lands near an edge of the rows in view in Chromium.
- 1d6a6b9: Speed up inserts and removals in Chromium and Firefox for fixed-height lists with whole-pixel rows at standard zoom and integer pixel density.
- d26ab68: Speed up the first Find in wrapping lists with `groupSize: 1` by skipping line wrapping and absolute positioning inside hidden blocks.
- d86dd3f: Make app search inserts and removals faster. Keep counts accurate when rows are inserted, removed or updated during a search.
- 0300172: Open and resize wrapping lists faster in Chromium and Firefox. When a single column has varying row heights, `groupSize: 1` and the default `split: "view"`, a hidden wrapper now groups rows until they scroll into view or Find reveals them. If you style those rows with `.fl-layer > .fl-group`, use `.fl-layer .fl-group` to match through the wrapper. Selectors that pick rows by position, such as `:nth-child()`, no longer match the same rows; mark the rows yourself instead.
- 781dfaf: Let Find reach fixed-height lists with one searchable column in older browsers that support `content-visibility: auto`.
- c5e3701: Keep the page responsive after scrolling a list while Find has tens of thousands of matches open.
- a3628e3: Align text in WebKit with the column edges after scrolling, edits and inserts.
- 75d83d4: Avoid a resize loop error when a virtualizer mounts the layer inside a resize callback in Safari 26.2 and later.
- a838944: Continue app search from the selected row inside a shadow root in WebKit.

## 0.4.1

### Patch Changes

- a48191d: Apply Next and Previous in order, ignore stale recounts, and cancel pending navigation quietly when the search is cleared or replaced.
- fab17c0: Keep the text layer small when scrolling through rows of different heights. Remove separators when a row loses cells and respect `searchable: [false]` for a single column.
- 21198bd: Document browser limits in the installed guides and remove links to retired research notes.
- 02ee6f5: Keep iOS Safari's find highlight on rows that Find reveals, and reach a match in a row that was on screen when the search started after Find wraps back to it.
- f50639a: Keep Chrome's current Find match when a large insert grows its block and the user scrolls away and back.
- b92d58d: Keep the last row editable after removing rows from a group, without leaving an extra cell or height strut.
- a58c78a: Document native Find timing, memory use and scroll height limits for large lists.
- 99a5149: Skip groups above a direct insertion or removal. Keep split row counts accurate as rows change, and finish preparing the remaining rows for Chrome Find after a removal. Keep earlier rows aligned when a virtualizer refresh changes both the row count and row heights.
- f2d1ae0: Put the install command first in the README and shorten the quick start.
- e4a70c1: Stop React text layers from rerendering every frame while waiting for a list. Back off checks for late refs and attach as soon as the owner rerenders with the ref ready.
- 7af26ce: Reattach the text layer when its container or scroll element changes in React, Vue, Svelte, Solid, and Angular. Keep the same layer across ordinary renders.
- 351851b: Keep the selected occurrence in a row with multiple matches when app search recounts after an edit.
- e7aa9e6: Wrap from the last row, keep matches inside one cell, and support large inserts. Stop reading rows when a local source is destroyed and release canceled requests.
- 49bddea: Warn once when the text layer grows to a size where native Find can count a match without bringing it into view.
- e4b7c9b: Build the package with tsdown and check the published JavaScript and TypeScript declarations with publint and Are the Types Wrong.

## 0.4.0

### Minor Changes

- 5c4243a: Use `await search.find(query)` to start an app search. `AppSearch.search(query)` is deprecated and remains available as an alias for one release.
  
  The package now includes Markdown guides for the installed version. Start at `node_modules/find-layer/docs/llms.txt`.
- 382af0a: Mount a text layer in a shadow root without adding the base CSS by hand. Pass the root to `onFindHint` to hear local reveals.
  
  Use `createLitTextLayer` from `find-layer/lit-virtualizer` with a `<lit-virtualizer>` element. The adapter reads the item count and uses Lit’s scroll method. `@lit-labs/virtualizer` is an optional peer.

### Patch Changes

- 6d6825f: App search no longer hangs on an empty query, a layer that starts empty reads each row once when rows arrive, and a `groupSize` below 1 is treated as 1 instead of stalling the build.

## 0.3.0

### Minor Changes

- 6c82302: Use `find-layer/vue`, `find-layer/svelte`, `find-layer/solid`, or `find-layer/angular` to make custom lists, TanStack Virtual, and virtua searchable with the browser’s Find bar. Each binding follows the row count and removes the layer on unmount.
  
  The optional peers start at Vue 3.5, Svelte 5.61, Solid 1.9 or 2.0, and Angular 22.

## 0.2.0

### Minor Changes

- 224fc25: Add a `searchable` option that leaves cells out of the layer, keep one copy of the rows in app search, and cut shown rows in smaller idle steps so scrolling stays smooth while the find bar is open.

## 0.1.1

### Patch Changes

- ce74f49: Fix stray boxes in Safari's match highlight and Safari's find bar counting from the wrong match after app search.
