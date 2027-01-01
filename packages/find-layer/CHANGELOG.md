# find-layer

## 0.8.4

### Patch Changes

- 4b649dd: Put highlights on the words with `appText()` when the page centers or right-aligns its text, as Vite's React starter does. If you added `.fl-layer { text-align: start }` for this, keep it: it also keeps long lists fast in Chromium.
- ba9de6b: On iPhone, TanStack Virtual lists go back to their own scroll correction as soon as a jump from Find ends or is stopped. Before, touching the list mid-jump could make a later row that grew, such as a streaming message, move the list once.

## 0.8.3

### Patch Changes

- 8d9b1b6: Long-press a word in a list or grid on iPhone to select it. Before, that selected other text on the page, such as a button's label. The handles drag across rows, and Copy keeps cells and rows apart.
- 092493e: On iPhone, long steps in Find end with the match on screen in TanStack Virtual and react-window lists that measure their rows, and mostly in virtua ones. Before, they could stop thousands of rows short.
- f385db4: Fix crashes in jsdom, so an app's own tests pass with `appText()`, `mouseSelection` or right-to-left text and no stubs.
- b796fe2: In Safari on Mac, a match in a list with more than 100,000 cells now gets the yellow highlight the first time Find reaches it. Before, it was gray until Find came back to it.

## 0.8.2

### Patch Changes

- d817410: Lists and grids find the first match sooner in Chromium. Pressing Ctrl+F or Cmd+F now gets the hidden rows ready while the page is idle, so there's less to do once you type.
- 32b45c4: Make the package about 0.4 kB smaller for every list, gzipped. Nothing works differently.

## 0.8.1

### Patch Changes

- 9dadb35: Scroll long `wrapText` chats more smoothly in Chrome, above all after a search. Each message that came into or left view made Chrome go through every element on the page to renumber lists. Chats inside a shadow root gain less.
- 8d81923: Jump around a list with measured rows faster. Each time the list measured new rows, the layer resized the text of every row that had been in view. It now resizes only the text near the view, and the rest when it comes back into view, so a jump in an 8-column grid takes about a quarter less work.
- ed22272: Scroll lists and grids more smoothly in Chromium on slow computers. Scrolling a row into view made the browser lay out its whole block of rows again, one row at a time. The layer now prepares several rows at once, so an 8-column grid on a CPU slowed four times drops far fewer frames. Grids with 20 columns or more gain little.

## 0.8.0

### Minor Changes

- 28c7c70: Support react-window lists that measure their rows. Pass the value from `useDynamicRowHeight` as `rowHeight` to `useReactWindowTextLayer`, as you do to `List`, and Find highlights the right spot as rows change height. With `wrap`, the layer also gives the list the heights of rows it hasn't drawn yet, unless you pass your own `setRowSize`. In any react-window list, `layer.measure()` now reads the row heights again, as the adapter's `refresh()` does. The error from calling `createReactWindowTextLayer` too early now says that the list has no element yet.

### Patch Changes

- cb1f196: In Chrome on Android, Find now stops on the match in unwrapped lists that guess their row heights. Before, a long jump often ended 20 to 100 rows away.
- a71e425: A `wrapText` chat keeps up with its messages after two rare edits. Adding many messages while dropping others could throw, which made React remove the chat. An edit that brought another edited message into view could make the layer stop following the messages, so old text stayed over the wrong ones and Find missed the new text.
- af74cb5: Go to the right match after a chat message changes. With `wrapText`, editing the message that held Find's match could make the next Enter skip it, even though the word was still there. This happened when the new text replaced several blocks, such as a list and a paragraph turned into one paragraph. Enter now finds the word in the edited message first. Joining two paragraphs can still skip it.
- 615f58d: Adding or removing a row no longer stalls Chromium in a long list with `groupSize: 1`.
- 461a211: Sort a chat faster. With `wrap: wrapText` and a framework hook following the rows, sorting 2,000 messages took about 175 ms in Chrome and 245 ms in Firefox, because the layer measured itself after every message that moved. It now measures once, and the same sort takes about 25 and 40 ms.
- 25399e6: Find shows the first match about twice as fast with 100,000 rows in Chrome and Edge 145 or later, and uses about half the memory. This applies to lists with one `rowHeight` and at least 100,000 cells, such as 34,000 rows with three searchable columns. Before, only lists with `ariaHidden` or `appText()` got this, and they still do at any length. Shorter lists, and lists with rows of different heights, work as before. In the longer lists, building the layer takes a little longer, and rows that have been in view leave the faster format. A pasted query with a tab in it doesn't match text in two cells of a hidden row there, and `textContent` can include the layer's own control characters. Copied text doesn't.
- 3dd869c: Sort, filter and replace rows faster in Firefox. With the React hook following the rows, a sort or filter of 2,000 rows took 38 to 104 ms and replacing every row of a 500-row list or grid took over 200 ms. A sort or filter now takes 13 to 33 ms and a replace 12 to 42 ms.
- 4b4b7d5: The first match in a long `wrapText` chat shows sooner in Chromium. Pressing Ctrl/Cmd+F, Ctrl/Cmd+G or F3 now lays out the hidden messages in short idle steps, instead of leaving it all to the first search.
- e255248: Streaming a reply no longer gets slower as a `wrapText` chat grows in Firefox. Every update made Firefox lay out all the hidden messages again, and each new list item made it renumber every hidden list.
- 4bf9845: In Firefox, Find scrolls sideways to a match in a wide list when its row is just out of view. Before, it scrolled to the right row but could leave the match past the edge.
- 18da1f7: Stop the development warning about row heights from appearing for new and streaming messages in a `wrapText` chat. The layer now waits until the list has placed a new message, and until a message has stopped changing for half a second, before it compares their heights.
- 9b05283: Keep a list's text visible when you call `insert()` before the new row count applies and the last row has no position yet. The text of almost every row disappeared until the list was next measured. This affected `useTextLayer` and its Vue, Svelte, Solid and Angular versions, in lists whose `getRowStart` returns `0` for a row the list hasn't placed.
- 6746f3f: Keep chat text the right size when an iPhone turns to landscape. On a page that doesn't set `text-size-adjust`, Safari enlarged the text of a `wrapText` chat, so it spilled out of its bubble and covered the next message. A value your page sets is still followed, and iPad is unchanged.
- 770169f: Keep the word Find jumped to in place while images load above it. In a `wrapText` chat, an image without a `width` and `height` that took more than a second to load pushed the word down, often out of view. The word now stays put for up to 30 seconds while images load, and is let go as soon as someone scrolls or presses a key in the chat, or clicks or taps anywhere on the page. On iPhone, a late image can still move the word. Set image sizes where you can, so nothing has to move.
- a848e92: Download images in a chat only as they come near the view. With `wrapText`, every image, iframe and video in every message started to download as soon as the chat opened. The layer's copies now always use `loading="lazy"`, also when your own markup says `eager`; your markup isn't changed. Firefox still downloads video and audio at once, since it can't load them lazily.
- e8001b0: A list or table stays on the page when one edit adds many rows and removes others. The layer could ask `getText` for a row that was gone, and the error made React remove the list. An app that calls `layer.insert` and then `layer.remove` itself could also be left with the wrong text in some rows.
- 0018d46: In Chrome on Android, a long press in an unwrapped list selects the word again, with handles and **Copy**. Before, adding find-layer made it select nothing. Pass `selectable: false` to keep it off.
- 001b267: Find the right row when many rows share the same text. In a list of repeated statuses, log lines or messages, adding or removing a row could make Find miss a new match or stop at one that was gone. After a change, the React, Vue, Svelte, Solid and Angular bindings now compare every row in the background, in short steps, and fix the ones that differ. When a comparison finds nothing to fix, the next one waits longer the longer it took, so a long list that changes all the time doesn't keep the page busy. In React this also catches rows whose text you edit or reorder out of view, within several seconds in a very long list that keeps changing. Call `update(i)` or `reset()` to update Find right away. A message still needs `update(i)` if only its formatting changed, or if its `getText` returns a node while `getRowId` is set. `getText` runs more often than before, so keep it free of side effects.
- ff65440: Keep a TanStack Virtual list in React correct when it resizes while React is still preparing a render that adds or removes rows. The layer used the new row count before the app had the rows, so the page logged a `getText` error, and a list with wrapped text could keep the wrong rows. The layer now waits until React has committed the new count.
- 3d743d4: Scrolling a chat or a list with measured rows no longer logs "ResizeObserver loop completed with undelivered notifications". The error only added noise to error trackers, in every browser. If you still see it with virtua, or with TanStack Virtual in Vue, Solid or Angular, it comes from the virtualizer.
- 23c073f: In Safari, **Cmd+A** then **Cmd+C** copies every row when a text field is the first thing on the page. Before, lists with `mouseSelection` or `appText()` copied only the rows near the view.
- d772240: **Ctrl+A** no longer freezes current versions of Chromium in a long list with `groupSize: 1`. At 10,000 rows it takes about 60 ms instead of 1.5 seconds.
- 18da1f7: Keep a chat's text on screen when a message arrives before the list knows its position. In a `wrapText` chat whose `getRowStart` returned `0` or nothing for a new message, as the react-virtuoso example did, the text of every message disappeared until the list next changed height. The layer now places such a message below the ones before it, and uses `rowHeight` when `getRowSize` returns nothing.
- a3de7e8: Keep a list's text on screen when a row arrives before the list knows its position. When `getRowStart` returned `0` for a new row, the text of every row disappeared until the list was next measured. The layer now places such a row below the ones before it, and uses `rowHeight` when `getRowSize` returns nothing.

## 0.7.0

### Minor Changes

- 7275efa: Keep a grid's own look. Pass `visibleText: appText()` from `find-layer/app-text`, and your cells keep drawing their text with its own colors, fonts and alignment. The layer becomes transparent and only carries the browser's highlights, which line up with your text without `columns` or `cellPadding`. Text that `getText` leaves out, such as row buttons and headings, stays your own, so people can still find and select it. Works with every adapter and framework.
- c397ffc: Find follows a list as it's filtered, sorted, edited or cut short. The React, Vue, Svelte, Solid and Angular bindings compare the rows in view with yours after each render and bring the layer up to date, so you no longer have to call `reset`, `insert` or `remove` yourself. When only some rows come or go, the rest keep Find's match, so a log that drops old lines or a chat that loads older messages doesn't lose it. A sort or a large filter rebuilds the text. Still call `update(i)` when you edit a row out of view, or a message whose `getText` returns a node while `getRowId` is set.
- a3208f6: In development, the layer now warns when its text no longer matches your rows, and when your rows and the layer both draw the same text, which makes Find count each match twice. Production builds leave the checks out.
- 2040604: The package is larger. The core is 18.2 kB minified and gzipped, up from 10.1 kB in 0.6.2, and the framework bindings and most adapters grew by 8 to 9 kB. The extra code is mostly what this release adds: following your rows as they change, faster search in long lists, and the Safari and mobile fixes.
- 860b7fb: Let people select and copy text in lists that use `appText()`, with nothing to turn on. Dragging, double-clicking a word, triple-clicking a row and Shift-clicking work, and Ctrl+A or Cmd+A copies every row. Pass `selectable: false` to keep it off. Lists where the layer draws the text still need `selectable: mouseSelection`, and warn in development when a drag selects nothing. Lists with `user-select: none` are left alone, also with `mouseSelection`, and so are presses where your code calls `preventDefault()` on `mousedown`. Lists that people drag rows in with pointer events should do one of the two.

### Patch Changes

- 967d20e: Fix long jumps in wrapped text in Chrome on Android. Find could stop several messages, or hundreds, away from its match in a long chat, because the page scrolls there smoothly while the list measures the messages it passes. The match now ends in view.
- 01c083c: Fix Find on Page on iPhone stopping short of a match in a wrapped list without `setRowSize` when the page was busy while Safari scrolled to it.
- 873e064: Copy rows as plain text. When a selection stays inside the list and covers more than one cell, the clipboard gets text with a tab between cells and a line break between rows, and no longer HTML. The HTML had no rows or cells, so a paste could put everything in one spreadsheet cell. Chats that use `wrap` still copy their formatting. To add your own HTML, handle `copy` and call `preventDefault()`.
- 81c3a1c: Fix copying a whole chat in Chromium. After Ctrl/Cmd+A, a copy held only the messages near the view unless the page had other text both before and after the chat. It now has every message.
- 91d55de: Keep a row in its columns when its first cell starts empty and `update()` fills it later. In the first row of each block, such as rows 0, 100 and 200, the text landed in the second column and pushed the rest of the row aside.
- fac6467: Shift+arrow keys select row by row even when they arrive faster than the page draws. The selection could jump past the list to the end of the page, or back to its start.
- 506a258: Find reaches rows out of view on sites whose CSS has `[hidden] { display: none }`, a common reset. Before, chats, lists with one row per group and lists with different row heights could only find the rows in view. In development, a warning now says when a style still hides those rows from Find.
- 8c76851: Keep the clipboard when a drag over a list selects no text. A list whose rows have no text of their own, such as one with `aria-label`s or `appText()`, could still end up selected, and copying then replaced the clipboard with nothing.
- 183221e: Show columns past the right edge in react-window. When a `List`'s rows are wider than the list, the layer stopped at the list's width, so text further right was missing and Find counted matches there without showing them. The layer is now as wide as the rows.
- 156caf7: Keep the selection on a right-click, a Ctrl+click on a Mac or the menu key in lists that use `mouseSelection` or `appText()`, so the menu's Copy works in Chromium and Safari.
- 9e56a39: Fix columns overlapping in Safari when `.fl-group` has padding or a border on the side the text starts from. Every column after the first sat too far toward that side by the same amount.
- 8ec3c62: Copy each row once as rich text in Safari when a selection covers the page around a list that uses `mouseSelection`. Pasting into an app that takes formatted text used to repeat every hidden row.
- c9c9a02: Go to the next match on every step in Safari in lists of more than 100,000 cells inside a shadow root. Find stayed on the first match for an extra step.
- 8e3e6aa: Bring a match into the window in Safari when the list itself is partly out of view. Find scrolled the list but not the page or pane around it.
- df470c9: Scroll to matches in Safari in lists inside a shadow root, such as Lit lists. Find selected the right row there but left it out of view.
- 60a70cb: Scroll to matches in Safari when a list or grid turns text selection off, as AG Grid does. Safari’s Find doesn’t scroll to text it can’t select, so the layer’s text is now selectable there whatever it inherits. In those lists, Select All and a drag across the whole list now also copy the rows near the view, or every row with `mouseSelection` or `appText()`. Lists that use `wrapText` copy every row, and a drag inside them still selects nothing.
- 224c794: Fix several small bugs:
  
  - The first in-app search works on sites whose security policy blocks blob workers. It used to fail and keep saying it was searching.
  - A chat created in a hidden tab no longer logs a false warning about row heights, and still warns about real ones later.
  - In Safari, Select All in a short chat copies every message when the first or last one is blank.
  - A cell that holds only a right-to-left mark no longer flips a minus sign in the next cell.
  - `getText` returning a number, or a cell that isn't a string, throws an error that says what's wrong.
  - In development, `getRowSize` without `getRowStart` logs a warning.
- 8875cbb: Find the first match in long lists faster in Chromium, with less memory, and keep scrolling and selecting text smooth while a search has many matches. This applies to lists with rows of one height and `ariaHidden: true` or `visibleText: appText()`. Lists that are right-to-left or have letter-spacing, more than 30 columns, or more than 18 with `appText()`, work as before. In the faster lists, a query with a pasted tab no longer matches text in two cells. While Find holds thousands of matches, copied text is exact, but code that reads `getSelection().toString()` gets control characters between cells and rows.
- d2c1df2: Keep text on its own row in dense lists with uneven row heights. When rows were about as tall as a line of text, the text slid further down with each row, by up to five rows, and the last rows of each block disappeared.
- 7fb5980: Show matches in columns past the right edge of the list. When rows were wider than the layer's container, the text there was cut off, and Find stopped at a match nobody could see. This also fixes long lines with `appText()`.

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
