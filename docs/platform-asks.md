# What the platform still can't do, and the asks

The text layer (designs.md A6) gets close to "best" for anything that fits in the DOM. These are the gaps left, ordered by how much they'd change, with a draft for each. Nothing here has been filed or posted. Asks 1–9 come from the research behind find-layer; ask 10 and the notes at the end come from building it.

| # | Gap | Who | Today's workaround | Ask |
|---|---|---|---|---|
| 1 | Moving a text node kills the browser's current match | DOM spec, all engines | Never move text; build rows around it | `moveBefore()` carries live ranges that move intact |
| 2 | Data that isn't in the DOM can't be found, counted or stepped to | HTML spec, all engines | Keep all text in the page; app search for the rest | Find-in-page hooks in two tiers, query-free first |
| 3 | Chrome lays out all hidden text on the first search (11 s at 1M rows) | Chromium | Keep text under ~200k rows | Search locked text without laying it all out, or time-slice it |
| 4 | Safari doesn't scroll to revealed matches | WebKit [304174](https://bugs.webkit.org/show_bug.cgi?id=304174) | Self-scroll from the selection on `beforematch` | Scroll after the reveal |
| 5 | Counts don't follow DOM changes | Chromium; Firefox and Safari cache | None | Recount on mutation, debounced |
| 6 | Visible text that shouldn't match does | WebKit ([`inert`, 269909](https://bugs.webkit.org/show_bug.cgi?id=269909)); Firefox (generated content) | Canvas for UI strings | Interop on what's findable |
| 7 | Overlay highlights depend on blend tricks | CSS; WebKit objects to `::search-text` | `mix-blend-mode: multiply` | `::search-text` everywhere |
| 8 | A query with thousands of matches makes every DOM change slow, during find and until the next garbage collection | Chromium, Gecko | Fewer DOM changes per scroll; don't merge text back eagerly | Keep find matches out of the live range list, as WebKit does |
| 9 | Text-fragment links froze Safari on a 100k-row page | WebKit | Fewer, larger hidden blocks (likely; the Mac test will tell) | Make the range finder linear ([draft in §4](#4-webkit-scroll-to-the-match-after-revealing-it)) |
| 10 | Cutting a text node with `splitText()` drops Chrome's find highlight on the cut-off part | Chromium | Cut inside `beforematch`, before Chrome re-adds the active marker | Move document markers into the new node on split |
| 11 | Revealing a `hidden="until-found"` element with full containment leaves its text unlaid-out in Firefox | Gecko | Leave out `style` containment | Lay out the contents when `hidden` is removed |
| 12 | Text fragment scrolling (fixed in find-layer) | find-layer | Ignore a collapsed caret when scrolling | None |
| 13 | Firefox matches text fragments once, at load; content added after load is never matched | Gecko (Chrome retries) | Build the text before load | Retry, as Chrome does, until the page settles |
| 15 | iOS Safari draws a darker band above a match whose line is split across text nodes | WebKit (iOS) | None, short of not cutting rows | Draw the highlight from the match's own text rects |

## 1. `moveBefore()` should carry live ranges that move intact

**Problem.** The DOM's [move](https://dom.spec.whatwg.org/#move) algorithm, used by `moveBefore()`, runs the [live range pre-remove steps](https://dom.spec.whatwg.org/#live-range-pre-remove-steps), so a range inside the moved node collapses to the old parent, exactly as with remove and insert (spec source at `dcd2afda`, 2026-12-15). Chromium 160 and Firefox 162 do that (test in measurements.md §6). Browsers hold the current find match as a live range (Chrome's `active_match_`) or as the selection (Firefox, Safari), so any library that moves rendered text, such as a virtual list adopting text into a row, sends the next Enter or Shift+Enter to the wrong place. The [blink-dev Intent to Ship](https://groups.google.com/a/chromium.org/g/blink-dev/c/YE_xLH6MkRs) records that browsers chose not to preserve live range state for `moveBefore()`, and the WPT [`selection-preserve.html`](https://github.com/web-platform-tests/wpt/blob/master/dom/nodes/moveBefore/selection-preserve.html) tests only partial-selection cases.

**Draft (whatwg/dom):**

> **Title:** `moveBefore()`: keep live ranges whose boundary points both move with the node
>
> When `moveBefore()` moves a subtree, live ranges whose start and end are both inside it are collapsed to the old parent by the live range pre-remove steps. The subtree moves intact, so these ranges could move with it.
>
> This matters for the selection and for find in page. Chrome keeps the current find match as a live range, and Firefox and Safari keep it as the selection. Virtual lists keep undrawn rows' text in hidden `until-found` elements and move it into a row when the row is drawn. That move collapses the match, so the find bar's next and previous continue from the wrong place. Measured in Chromium 160 and Firefox 162 with their real find bars: [link to the evidence].
>
> Proposal: in the move algorithm, before the live range pre-remove steps, note every live range whose start node and end node are both inclusive descendants of the node. After the insert, restore those ranges to the same nodes and offsets. Ranges with only one end inside keep today's behavior. A new API has no compat burden, and the only change is that fewer ranges collapse.

Blink seems to have tried this once. `Document::NodeWillBeRemoved` still says the normal range reset runs "when we *are* [in `moveBefore()`] but when range preservation is disabled (it is by default)", yet the loop below it runs unconditionally ([document.cc L6672-6677](https://github.com/chromium/chromium/blob/dc91d0a8ef03d6061d9a698ab974f826d807835f/third_party/blink/renderer/core/dom/document.cc#L6672-L6677)). No such flag is left in `runtime_enabled_features.json5` at that commit. Whoever picks this up should find out why it was dropped.

## 2. Find-in-page hooks for content that isn't in the DOM

**Problem.** Even with every row's text in the page, three things stay out of reach:

- data the client never loaded (a server-side table, a chat history);
- 1M+ rows, where keeping all text in the DOM costs Chrome a long first search (gap 3);
- a hint that find is open, so a page can stop reordering or moving nodes while it is.

[whatwg/html#2858](https://github.com/whatwg/html/issues/2858) has been open since 2017. The 2018 API was dropped after TAG review over hijacking, blocking, and privacy (specs-and-proposals.md §4, §6). A design that answers those objections (§6.5) can be split into a cheap first tier and a consented second tier.

**Draft (whatwg/html, as a comment on #2858 or a new issue):**

> **Title:** Find in page for virtualized and unloaded content, without exposing the query
>
> Virtual lists, grids, chat logs and canvas apps show a fraction of their text. Libraries now keep the rest in `hidden="until-found"` stand-ins so native find works (vercel-labs/ui, Bluesky, React Aria panels). That works up to roughly 100k rows; past that the DOM cost and the browser's search cost grow too large, and data that was never loaded can't be found at all. Sites that need more hijack Cmd+F and lose the browser's find, which GitHub and Discourse have since undone.
>
> **Tier 1: session events, no query.** Fire `findstart` and `findend` on the document when the user opens and closes find in page for this document, debounced, never per keystroke. The page learns only that find is open, which it can already guess from a Cmd+F keydown or a window blur on desktop. Pages use it to keep the DOM stable during find and to prepare stand-ins.
>
> **Tier 2: a registered provider, query only on the user's say-so.** A page registers a find provider for an element before find starts:
>
> ```js
> list.findProvider = {
>   // Called only after the query settles (or on Enter), for queries of 3+
>   // characters, with the browser's own case and diacritic options.
>   async search(query, { matchCase, wholeWord, signal }) {
>     return { count, matches: [{ key, estimatedOffset }] } // in document order
>   },
>   // The user stepped to a match the page holds but hasn't rendered.
>   async reveal(key) { await renderRow(key) },
> }
> ```
>
> The browser merges the provider's count into its own, keeps the highlight, scrollbar ticks and stepping, and after `reveal` finds the real text in the DOM. The provider can only add matches, never remove the browser's. To meet the privacy concerns raised in TAG #236 and in HTML's own note on find-in-page side channels, browsers call `search()` only after an explicit action in the find bar, such as a "Search all of [site]" button, or a permission. The page then knows the query, as it would with its own search box, and the user chose that.

## 3. Chrome: searching hidden text shouldn't need all of it laid out

**Problem.** `TextFinder::FindInternal` forces every activatable display lock and updates style and layout for the whole document before searching ([text_finder.cc L252-L259](https://github.com/chromium/chromium/blob/dc91d0a8ef03d6061d9a698ab974f826d807835f/third_party/blink/renderer/core/editing/finder/text_finder.cc#L252-L259)), because `FindBuffer` reads text from the layout tree. With the text layer at 1M rows (60 MB of text in 10,000 hidden groups), the first search blocked the page for 11.1 s. Later searches took 0.4–1.3 s, so the cost is the first layout, not the matching. At 100k rows it's 0.8 s (measurements.md §4). Firefox searched the same page in 0.8–2.7 s each time.

**Draft (crbug, Blink>Editing>Find):**

> **Title:** First find-in-page search lays out all `hidden=until-found` content (11 s with 1M rows)
>
> Repro: [text-layer.html?n=1000000&row=16]. It has 10,000 `hidden="until-found"` blocks, each with one text node of 100 lines. Type a word in the find bar. The first match arrives after 11 s, with the main thread blocked; later queries take under 1.3 s. A trace shows the time in `Document::UpdateStyleAndLayout` under `FindInternal`, with every display lock forced activatable.
>
> Suggestions: search locked subtrees from DOM text and lay out only the block that holds the match. Or run the first search in slices, as `FindTaskController` does for counting. Or keep layout results for re-locked `until-found` subtrees so the cost isn't repeated after DOM changes.

Two smaller Chromium asks belong with it:

- **Re-find after a removed match goes one way only.** When `beforematch` handling removes the match, `TextFinder::Scroll` runs `FindInternal` again from the collapsed point ([L1085-L1112](https://github.com/chromium/chromium/blob/dc91d0a8ef03d6061d9a698ab974f826d807835f/third_party/blink/renderer/core/editing/finder/text_finder.cc#L1085-L1112)). That finds the right replacement only when the new content sits after that point in the search direction. Searching from the removed range's original position in both directions would make replacement-based designs (A5 in designs.md) work.
- **Live count.** DOM changes after counting don't update the total (platform-chromium.md §4). Firefox recounted on the next step in the mutation scenario; Chrome kept "3".

## 4. WebKit: scroll to the match after revealing it

[WebKit 304174](https://bugs.webkit.org/show_bug.cgi?id=304174) remains open. On the macOS find path WebKit requests a scroll before revealing hidden ancestors. The first Safari 27.0.1 run moved only on a later press. The old scenario links also dropped `selfscroll=0`, so the report cannot establish which scrolls were native. See the [source analysis](safari.md) and [controlled retest](../safari-checklist.md) before drawing a conclusion about Safari 27.

Text-fragment links in Safari are a separate problem, [ask 9](#9-webkit-text-fragment-links-shouldnt-freeze-pages-with-many-hidden-blocks).

## 5. Counts that follow the page

All three engines cache counts: Chrome never recounts after DOM changes, Firefox caches per query and caps at 1,000, and Safari caps at 1,000 (platform-gecko.md §4, platform-webkit.md §4). For a list whose data streams in, a count that's right at the moment of the search and wrong a second later is the most visible flaw left. The ask: recount after DOM mutations that touch matched or matchable text, debounced the same way as typing, and show "1,000+" while counting beyond the cap rather than freezing at it.

## 6. Interop on what's findable

- WebKit finds text under `inert`, while Chrome and Firefox (124+) don't (specs-and-proposals.md §1.5).
- Firefox finds CSS generated content (`::before`/`::after`), by design. Chrome and WebKit don't. This test's own instructions, drawn with `content: attr()`, were counted as matches in Firefox until they moved to canvases (measurements.md §7).

So no cross-browser way exists to show text that find skips, short of canvas. A shared rule would help every app that shows UI chrome beside searchable content. The candidate is the `user-find` property in [csswg#3460](https://github.com/w3c/csswg-drafts/issues/3460).

## 7. `::search-text` in every engine

A canvas overlay or a design that keeps searchable text transparent needs the highlight to show without the text. Today that takes `mix-blend-mode: multiply` on the overlay (prototypes/canvas.html), which works but changes how highlights blend in dark mode. `::search-text` and `::search-text:current` ship in Chrome 144 only. WebKit argues they let pages disable find's highlight (specs-and-proposals.md §2.3). A compromise that only allows `color`, or a UA rule that keeps the highlight visible, would answer that objection and still serve overlays.

## 8. Find matches shouldn't slow every DOM change

**Problem.** Chrome and Firefox keep a live `Range` for every match they count, and every DOM change in the document visits every live range. With a query that matches 12,500 rows, each jump of the text layer to a new part of the list took 2.1–7.2 s in Chrome and 0.7–0.9 s in Firefox, against 23–38 ms with no query. UI SDK's virtualizer took 8–44 s per jump. Render all, which changes nothing on scroll, didn't slow down. The cost also outlives the query: dropped ranges stay registered until a garbage collection. A forced `gc()` in Chrome took jumps from 447–558 ms to 56–73 ms. Firefox stayed slow through a query change, Esc and about half a minute of use, then recovered after 60 s idle. Details and sources: measurements.md §8. At 1M rows, after `tyrell` (125,000 matches), Firefox 162 took about 6 ms per attribute change, 3 ms per element insert and 17 ms per `splitText` anywhere in the page, against under 0.1 ms before the query, still 30 s after Esc; at 100k rows the same changes took 0.1–0.6 ms.

WebKit shows it can be done without live ranges. Its find controllers hold `SimpleRange` and `WeakSimpleRange` values, which aren't in the document's range list, and paint matches with per-node markers ([FindController.h L151](https://github.com/WebKit/WebKit/blob/9f477a2e4a509e1ab36f8848fc0c7480c8a5eb2e/Source/WebKit/WebProcess/WebPage/FindController.h#L151), [WebFoundTextRangeController.h L119](https://github.com/WebKit/WebKit/blob/9f477a2e4a509e1ab36f8848fc0c7480c8a5eb2e/Source/WebKit/WebProcess/WebPage/WebFoundTextRangeController.h#L119)). The Safari checklist measures whether that keeps Safari fast.

**Draft (crbug, Blink>Editing>Find):**

> **Title:** Find in page keeps a live Range per match, so every DOM change costs O(matches), during find and until the next GC
>
> Repro: [text-layer.html?n=100000]. Type `tyrell` (12,500 matches) in the find bar, then jump the list with the scrollbar. Each jump takes 2–7 s, against 23–38 ms with no query. The page splits and merges text nodes as rows scroll into view, a few hundred DOM changes per jump.
>
> `TextFinder::find_matches_cache_` holds a `Member<Range>` per match ([text_finder.h L136-144](https://github.com/chromium/chromium/blob/dc91d0a8ef03d6061d9a698ab974f826d807835f/third_party/blink/renderer/core/editing/finder/text_finder.h#L136-L144), [L295](https://github.com/chromium/chromium/blob/dc91d0a8ef03d6061d9a698ab974f826d807835f/third_party/blink/renderer/core/editing/finder/text_finder.h#L295)). Each one sits in `Document::ranges_`, which `DidSplitTextNode`, `DidMergeTextNodes`, `NodeWillBeRemoved` and the other mutation hooks loop over ([document.cc L6618-6790](https://github.com/chromium/chromium/blob/dc91d0a8ef03d6061d9a698ab974f826d807835f/third_party/blink/renderer/core/dom/document.cc#L6618-L6790)). `ranges_` holds weak references, so after the query changes or the bar closes, the old ranges stay until a GC. With `--js-flags=--expose-gc`, calling `gc()` after switching to a 3-match query took jumps from 447–558 ms to 56–73 ms.
>
> Suggestions: keep the match cache as static ranges or `FindBuffer` offsets, and keep only the active match live, as WebKit's `FindController` does with `SimpleRange`. At minimum, take the cached ranges out of `ranges_` when the cache is cleared, rather than waiting for a GC.

**Bugzilla draft (Toolkit :: Find Toolbar, unfiled)**

**Summary** — Thousands of find matches slow down attribute changes on unrelated elements, even past the 1,000-match count limit.

**Steps to reproduce** in Firefox 162.0 on Linux (Playwright 1.66, headed, build 20261208141603)

1. Save the HTML below as `many.html` and open it on localhost. Click **Measure 500 attribute changes** for five baseline timings.
2. Press Ctrl+F, type `tyrell`, wait five seconds, press Enter twice, then Shift+Enter twice. Leave about 1.5 seconds between steps and keep the bar open.
3. Measure again. Repeat in a fresh document with `many.html?3` and `many.html?1250`. The row count and code stay the same. Only the number of matching rows changes.

```html
<!doctype html>
<meta charset="utf-8">
<title>Find and unrelated attribute changes</title>
<button id="measure">Measure 500 attribute changes</button> <output id="times"></output>
<div id="rows" style="white-space:pre; height:540px; overflow:auto"></div>
<script>
  const count = +(location.search.slice(1) || 12500)
  for (let i = 0; i < 100000; i += 100) {
    const block = document.createElement("div")
    block.textContent = Array.from({length: 100}, (_, j) => {
      const n = i + j
      return n + (n % 8 === 7 && n < count * 8 ? " Tyrell" : " Acme")
    }).join("\n")
    rows.append(block)
  }

  function sample() {
    const start = performance.now()
    for (let i = 0; i < 500; i++) measure.setAttribute("data-i", i)
    return Math.round(performance.now() - start)
  }

  measure.onclick = () => {
    const ms = Array.from({length: 5}, sample)
    times.textContent = ms.join(", ") + " ms"
    return ms
  }
</script>
```

**Expected** — Changing a button's data attribute should cost about the same regardless of how many lines match in its sibling.

**Actual** — The median time for 500 writes was 1 ms before searching. After stepping, it was 1 ms with three matches, 19 ms with 1,250 matches and 547 ms with 12,500 matches. These measurements used XTEST for the real find bar and called `measure.onclick()` directly to keep focus there. The selection followed rows 7, 15, 23, 15, 7 in every run. There is no virtualization, hidden content, text splitting or scrolling in the timed loop.

**Possible cause**

`FinderIterator._findAllRanges` pushes every match into `this.ranges` and caches the list when it finishes ([FinderIterator.sys.mjs L674, L713, L232](https://github.com/mozilla-firefox/firefox/blob/2300983ce3db17171ce897da69650fd11543a51a/toolkit/modules/FinderIterator.sys.mjs#L674)). Reaching the counter limit removes its listener while iteration continues (L690–695). Each range registers as a mutation observer on its root ([Range.cpp L1295-1301](https://github.com/mozilla-firefox/firefox/blob/2300983ce3db17171ce897da69650fd11543a51a/dom/base/Range.cpp#L1295-L1301)). With 12,500 matches, each jump of a virtual list that splits and merges text nodes took 0.7–0.9 s, against 28–38 ms with no query. `onFindbarClose` calls `iterator.reset()`, which empties the array, but the ranges stay registered until they are collected. The cost lasted through a query change, Esc and about half a minute of use, and was gone after 60 s idle.

**Suggested fix**

Stop iterating when no listener needs more ranges. Consider caching offsets or static ranges and unregistering cached ranges on reset.

A broader fix would help every page with many live ranges, such as editors: index live ranges by their boundary nodes, so a mutation visits only the ranges whose boundaries it touches. That is a bigger change, and the find caches alone account for the cost measured here.

## 9. WebKit: text-fragment links shouldn't freeze pages with many hidden blocks

**Problem.** In the research, Safari 27.0.1 under WebDriver froze on a text-fragment link (`#:~:text=`) into a page with about 6,250 `hidden="until-found"` blocks, even when the target was already on screen. The page never finished loading the link.

**Likely cause.** `FragmentDirectiveRangeFinder::rangeOfStringInRange` calls `findPlainText` from each block to the end of the document. That `TextIterator` pass emits nothing for `until-found` content that was never laid out, so the work grows with the number of blocks times the size of the page.

**Status in find-layer.** The first Mac run with find-layer's current layout (1,000 blocks of 100 rows at 100,000 rows) didn't freeze. WebKit reached the right block, but the indicator landed on its first ID; that placement is covered in [safari.md](safari.md), and the [Mac checklist](../safari-checklist.md) retests it. A layer with a small `groupSize` and many rows can still reach the block counts that froze.

**Draft (WebKit Bugzilla, DOM):**

> **Title:** Text fragment links to `hidden="until-found"` content hang on pages with many hidden blocks
>
> `FragmentDirectiveRangeFinder::rangeOfStringInRange` calls `findPlainText` from each block to the end of the document, and that `TextIterator` pass emits nothing for `until-found` content that was never laid out, so the work grows with the number of blocks times the size of the page. Safari 27.0.1 under WebDriver froze on a page with about 6,250 hidden blocks, even for a target already on screen. Repro: [test page and steps].

## 10. Chrome: `splitText()` should carry find highlights

**Problem.** `Text.splitText()` keeps every live range, so the find bar's current match survives a cut and the next Enter goes to the right place. Its highlight doesn't survive. Blink's split runs `SetDataWithoutUpdate` and then `DidModifyData`, whose marker update drops the markers past the cut, and the new node gets none. `TextFinder::Scroll()` re-adds the active match's marker only once, in the animation frame that fires `beforematch`, scrolls, and then adds the marker if it's missing. A cut made inside `beforematch` therefore keeps the highlight; a cut made later, for example when the list scrolls and cuts the rows now in view, leaves the current match and every highlight-all marker in the tail unpainted, while stepping stays correct. Seen in Chromium 160 with find-layer before its workaround: the order scenario stepped 1/3, 2/3, 3/3 correctly with no highlight on steps 2 and 3.

**Workaround in find-layer.** In Blink, cut the whole revealed block inside `beforematch`, and finish cutting shown blocks in idle time so find never steps into an uncut row.

**Draft (crbug, Blink>Editing>Find):**

> **Title:** Text.splitText() drops find-in-page highlight markers on the new node
>
> Repro: a `<div>` with one text node "alpha beta gamma". Find "gamma" with the find bar. Then, from script, `div.firstChild.splitText(6)`. The match still steps correctly, but "gamma" is no longer highlighted, and the active-match highlight doesn't come back until find runs again.
>
> `DocumentMarkerController` moves markers when text is inserted or removed, but on split the markers past the offset are dropped from the old node and never added to the new one. Moving them, as `Document::DidSplitTextNode` already does for ranges, would keep highlights on pages that cut text nodes to lay them out, such as virtual lists that keep all text in the DOM for find.

## 11. Firefox: revealed until-found content with full containment isn't laid out

**Problem.** Give an element `contain: strict` (or `size layout paint style`) and `hidden="until-found"`, let a layout pass, then remove `hidden`. Firefox 162 shows the element at its size, but its text has no layout: ranges inside report an empty rect and nothing paints, until something inside the element changes. Any three of the four containment types work; all four don't. Chromium lays it out. `packages/find-layer/bench/firefox-contain-repro.mjs` prints the text width per containment value.

**Workaround in find-layer.** Blocks use `contain: size layout paint`.

**Draft (Bugzilla, Core :: Layout):**

> **Title:** Content of a `contain: strict` element is not laid out after `hidden="until-found"` is removed
>
> `<div style="contain: strict; height: 200px; white-space: pre" hidden="until-found">alpha</div>`; after a frame, `removeAttribute("hidden")`, then another frame. The text's range rect is empty and nothing paints. `contain: size layout paint` works. Firefox's own find path doesn't hit this only because pages usually change the content in `beforematch`.

## 12. Text fragment scrolling (fixed in find-layer)

Firefox 162 centers the matched text and leaves a collapsed selection at the start of the revealed block. On the next frame find-layer treated that caret as a find match and scrolled a second time. At 100k rows the second scroll moved the center from row 87,437 to row 87,400. With the fallback disabled, the text stayed in view.

The fallback now requires a noncollapsed selection. The [regression page](../packages/find-layer/test/unit/fragment.html) uses a match 37 lines into a hidden block. Open it with `#:~:text=zebracrossing` after building the library. No browser change is needed.

## 13. Firefox: text fragments added after load are never matched

**Problem.** Firefox looks for the text directive's match once, around load. A list that creates its text in a framework effect after load (React lists in the test page) never reveals the match. Chrome keeps retrying until the page settles and finds it with the same pages. For find-layer, the advice is to create the layer before load.

**Ask.** Retry the match on DOM changes for a bounded time after load, as Chrome does.

## 14. WebKit: the find bar's index should follow the found match

**Status: not reproduced.** The third Mac run showed the right index in every variant, with and without cuts ([third Mac run](safari.md#third-mac-run)). The draft stays in case it comes back; don't file it.

**Problem.** In Safari 27.0.1, the "n of m" index on a 100,000-row page was often one off after the find bar revealed `hidden="until-found"` content, while the selection, and so the page, went to the right match. WebKit keeps the index as a counter that each step moves by one, and recomputes it from the selection only when the selection's bounds are empty.

**Draft (WebKit Bugzilla, WebKit Process Model or Text):**

> **Title:** Find-in-page match index drifts from the found match after revealing hidden=until-found content
>
> `FindController::updateMatchIndex` increments or decrements `m_foundStringMatchIndex` on every step, and `findString` recomputes it through `Page::findTextMatches` only when `selectionBounds()` is empty. The index is never derived from the range the step found. On a page whose matches sit in `hidden="until-found"` blocks, the displayed "n of m" was one off after reveals, while the selection was on the right match. `indexForSelection` also returns 0 when no frame has a range selection, and uses a strict comparison that its own FIXME says is wrong for adjacent matches. Suggested fix: after each step, set the index from the position of the found range among the counted matches. Repro: [test page and steps].

## 15. WebKit (iOS): the find highlight shouldn't change with how a line is split into text nodes

**Status: draft, from the iOS 27.2 Simulator only.** Not checked on a real iPhone or in Safari on the Mac.

**Problem.** When Find opens on a match that's already on screen, iOS Safari draws a second, darker yellow band directly above the highlight if the match's line is made of more than one text node. A page without find-layer shows it: a `white-space: pre` block whose lines are each three adjacent text nodes. In find-layer, the match's `getClientRects()` returned one rect of the text's height in every variant, so the band comes from the highlight, not from the page's geometry. A line that is one text node gets one taller highlight with no band. find-layer cuts visible rows into one text node per cell, so its drawn rows show the band. Removing the spacers, dropping their margins, or moving each cell's tab or line break into the previous node left the band in place ([iOS run](safari.md#ios-simulator-run)).

**Draft (WebKit Bugzilla, Text):**

> **Title:** [iOS] Find in page draws a darker band above a match whose line spans several text nodes
>
> Open a page with a `white-space: pre` block whose lines are built from adjacent text nodes, for example `block.append("INV-0000006", "  row 5", " kiwifruit\n")`, with the match on screen. Search for "kiwifruit" from the address bar. Expected: one yellow highlight on the match, as when the line is one text node. Actual: the highlight is shorter, and a darker yellow band the width of the match sits directly above it. Matches that Find reveals after scrolling don't show the band. iOS 27.2 Simulator, iPhone 18 Pro.

## What building find-layer changed

- **iOS Safari keeps its current match as a marker on a text node.** `WebFoundTextRangeController` adds the active-match marker to the node it found, and `splitText()` doesn't move it, as in Chrome (ask 10). On iOS the layer now leaves a block that Find revealed uncut until it leaves the view.
- **Cutting rows during an iOS Find step broke the next step.** Find scrolls smoothly to a revealed match. When the layer cut the blocks that scroll passed, the next step to a match found in a row that was drawn at the start moved the "n of m" index but neither revealed nor scrolled to it. A page that only hides and shows blocks didn't reproduce it, so the WebKit cause isn't isolated. On iOS the layer now waits a second after a reveal before cutting blocks the scroll brings into view.
- **Ask 8 also affects attribute changes.** Even with `split: "all"`, scrolling updates block visibility, spacer margins and row decorations. Firefox 162 still took 0.5–0.56 s per jump right after stepping through 12,500 matches. The button repro isolates that cost without touching the matched text.
- **Ask 3 still decides the 1M case.** At 1M rows Chrome stepped correctly but needed several seconds per step while it counted, and Firefox's jumps took 13 s with a dense query. App search is the honest answer there.
- **Cases 10–13** came from differences between engines. Case 12 turned out to be a find-layer bug.

## What would make Cmd+F "best ever"

With asks 1, 3 and 4, the text layer stops being the only safe design: libraries could keep rendering rows their own way and move text in, Chrome would handle a million rows, and Safari would behave like the others. Ask 2 is the only one that reaches data outside the DOM, and the only one that needs a new privacy model, so it will be the slowest. Ask 8 is an engine change with no web-facing API, and it removes the text layer's one cost that grows with the query. Asks 5–7 are polish.
