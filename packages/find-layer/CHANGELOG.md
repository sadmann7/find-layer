# find-layer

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
