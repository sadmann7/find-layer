# Safari find and text fragments

## Run history

These manual runs used Safari 27.0.1 on a Mac with 100,000 rows. They all
predate 0.2.0, which changed how the layer cuts visible rows.

- **Before 0.1.0** the second run reached the expected rows when stepping
  forward and backward, wrapping, editing, opening deep links and using all
  three virtualizer adapters. Safari capped the displayed count at 1,000.
- **0.1.0** passed match order and deep links. The third run found a stray
  highlight on a split row and a count that started at one after switching
  from app search.
- **0.1.1** addressed both problems. No Mac run has confirmed the fixes.

## First Mac run

The first Safari 27.0.1 run used the build before the Firefox caret fix, 100,000 rows and Begins with. It counted the three matches but often needed a second press to show a newly found group. The trace in [the retest](../safari-checklist.md) distinguishes an engine that sends no first-step signal from a selection lost during layout. These are source-based predictions until that run. The links below use a public WebKit release tag for reproducibility. They do not establish the exact revision shipped on the tester's Mac.

## Native find

1. [FindController](https://github.com/WebKit/WebKit/blob/WebKit-7625.1.29.14.1/Source/WebKit/WebProcess/WebPage/FindController.cpp#L479-L515) suppresses the editor's ordinary scroll. If the previous selection has empty bounds it can recompute the index and set `NoIndexChange`. [Editor](https://github.com/WebKit/WebKit/blob/WebKit-7625.1.29.14.1/Source/WebCore/editing/Editor.cpp#L4052-L4082) searches from the previous selection and normally installs a new visible selection. [FrameSelection](https://github.com/WebKit/WebKit/blob/WebKit-7625.1.29.14.1/Source/WebCore/editing/FrameSelection.cpp#L464-L476) queues and coalesces document `selectionchange` events. An index alone cannot establish when the DOM changed or whether app search handed off correctly.
2. On the Mac path [FindIndicator](https://github.com/WebKit/WebKit/blob/WebKit-7625.1.29.14.1/Source/WebKit/WebProcess/WebPage/FindIndicator.cpp#L93-L102) tries to scroll the selection **before** revealing its ancestors. [LocalFrameView](https://github.com/WebKit/WebKit/blob/WebKit-7625.1.29.14.1/Source/WebCore/page/LocalFrameView.cpp#L3546-L3553) returns early for skipped content. [WebKit 304174](https://bugs.webkit.org/show_bug.cgi?id=304174) remains open. The [iOS path](https://github.com/WebKit/WebKit/blob/89a007a22242c9236657a1ba9b6c35ddaa620989/Source/WebKit/WebProcess/WebPage/WebFoundTextRangeController.cpp#L264-L297) differs.
3. [HTMLElement](https://github.com/WebKit/WebKit/blob/WebKit-7625.1.29.14.1/Source/WebCore/html/HTMLElement.cpp#L257-L262) implements until-found with hidden content visibility. [FindRevealAlgorithms](https://github.com/WebKit/WebKit/blob/WebKit-7625.1.29.14.1/Source/WebCore/dom/FindRevealAlgorithms.cpp#L67-L96) walks ancestors inside out, synchronously dispatches a bubbling, noncancelable `beforematch`, rechecks connectedness and state, then removes `hidden`. Removing the attribute in that handler can abort the remaining reveals. See [WebKit 297158](https://bugs.webkit.org/show_bug.cgi?id=297158), the [HTML find algorithm](https://html.spec.whatwg.org/multipage/interaction.html#interaction-with-details-and-hidden=until-found) and [WPT on changing attributes during dispatch](https://github.com/web-platform-tests/wpt/blob/master/html/editing/the-hidden-attribute/beforematch-attribute-removal-001.html). This path gives no reason to expect a mandatory second press.
4. The old handler cut the selected node and read geometry while the browser was still revealing it. [Range::textNodeSplit](https://github.com/WebKit/WebKit/blob/WebKit-7625.1.29.14.1/Source/WebCore/dom/Range.cpp#L1046-L1078) updates live range boundaries without the explicit selection synchronization done by [setStart and setEnd](https://github.com/WebKit/WebKit/blob/WebKit-7625.1.29.14.1/Source/WebCore/dom/Range.cpp#L125-L162). The [active marker](https://github.com/WebKit/WebKit/blob/WebKit-7625.1.29.14.1/Source/WebKit/WebProcess/WebPage/FindController.cpp#L594-L616) follows the reveal. [FindIndicator](https://github.com/WebKit/WebKit/blob/WebKit-7625.1.29.14.1/Source/WebKit/WebProcess/WebPage/FindIndicator.cpp#L57-L80) makes a separate native image from selection geometry. A stale selection or rectangle is plausible. Only the browser paints the yellow image.

On Apple WebKit the handler now pins the group and leaves its contents untouched. A noncollapsed selection in that group can drive scrolling on the queued event or the next frame. A selection in a still-hidden group can also initiate reveal. The ordinary scroll handler formats a whole group after reveal, so a later link to a different row of that group already has stable cell nodes. If splitting leaves the visible endpoints behind, the layer restores them from the live range, preserving direction. Existing guards keep the selected group out of eager and idle merges. Neighbor groups would not reach matches 30,500 rows apart. If neither event exposes a destination, the library has no query or match index to infer it from.

## Columns

WebKit advances an [atomic inline box by its margin box](https://github.com/WebKit/WebKit/blob/WebKit-7625.1.29.14.1/Source/WebCore/layout/formattingContexts/inline/InlineLine.cpp#L558-L577). A preserved tab normally advances to a [tab stop](https://github.com/WebKit/WebKit/blob/WebKit-7625.1.29.14.1/Source/WebCore/platform/graphics/FontCascadeInlines.h#L76-L96). At zero tab size and normal letter spacing the advance should be zero. See [WPT for zero-size tabs](https://github.com/web-platform-tests/wpt/blob/master/css/css-text/tab-size/tab-size-integer-003.html) and [inline tab stops](https://github.com/web-platform-tests/wpt/blob/master/css/css-text/tab-size/tab-size-inline-002.html). These tests do not cover measuring newly split hidden text.

A width of zero for the ID would give the spacer the entire column width, shifting the customer right by one ID. That fits the reported shift. The [tagged range measurement](https://github.com/WebKit/WebKit/blob/WebKit-7625.1.29.14.1/Source/WebCore/dom/Range.cpp#L1109-L1124) uses ordinary layout. [Newer source](https://github.com/WebKit/WebKit/blob/89a007a22242c9236657a1ba9b6c35ddaa620989/Source/WebCore/dom/Range.cpp#L1130-L1159) explicitly forces layout of skipped content. Waiting for visibility avoids depending on either behavior and keeps the text nodes in place. Wrapping existing text in grid cells would reparent the nodes.

## Text fragments

[LocalFrameView](https://github.com/WebKit/WebKit/blob/WebKit-7625.1.29.14.1/Source/WebCore/page/LocalFrameView.cpp#L3158-L3197) stores a static annotation range, sets the common ancestor as the [CSS target](https://github.com/WebKit/WebKit/blob/WebKit-7625.1.29.14.1/Source/WebCore/css/SelectorChecker.cpp#L1102-L1105), reveals it, then uses the original offsets for temporary selection and scrolling. [WPT](https://github.com/web-platform-tests/wpt/blob/master/html/editing/the-hidden-attribute/beforematch-scroll-to-text-fragment.html) checks that the attribute is still present during dispatch and scrolling follows. It does not test the Mac find bar or splitting a target.

The Firefox fix rejects the collapsed caret. It cannot preserve static offsets. Cutting all 100 rows during dispatch shortened the original node to the first ID, exactly where Safari drew the wrong highlight. The WebKit path protects the CSS target from both splits and merges, including on later scrolls. For an uncut target it uses evenly spaced native tab stops ending at the last column. The test page uses two 113 px tracks in Apple browsers so those stops align with its measured rows. The note still starts at 226 px plus the list padding. Adapter groups without struts use their average line height. Intermediate unequal column positions and genuinely different row heights can be approximate while the fragment stays active. Pre-splitting with `split: "all"` avoids this tradeoff at additional memory cost.

## Reading the trace

Use `?safari=1` and finish each run. Times are milliseconds relative to list setup. `beforematch` is capture phase, `onReveal` is the layer callback, and `revealed` / `hidden` are mutation observer delivery times. `frame` samples the selection rectangle after dispatch. Its inferred row describes DOM geometry only. The native indicator cannot be inspected by the page. A `self-scroll-skipped` event means the disabled callback intercepted a request. Compare the first scroll with the first reveal in the off run, before another key. Subsequent presses can scroll to an already visible group even with the bug present.

## Second Mac run

Safari 27.0.1 on macOS, 100,000 rows, against `safari-fixes` (1a8bed1).

**Passing:** order, wrap and Shift+Enter with one press per match (6/6); first and last rows; edits under an open find bar; scrolling away; matches at the start of a row; thousands of matches, with jumps of 16–34 ms (median 33) while the bar is open; the deep link to row 87,437 with the highlight on the word; and all three adapters (6/6 each) with columns aligned. [WebKit 304174](https://bugs.webkit.org/show_bug.cgi?id=304174) is still open in 27.0.1, so the layer's self-scroll stays.

**Open:**

1. **A stray yellow box one line above the match** on row 5, which is drawn before the search (scenario 3). It stays after the indicator's animation.
2. **Safari's "n of m" index is often one off after reveals** (scenarios 3, 4 and 7, and the TanStack adapter). The page always lands on the right row.
3. **The handoff from app search starts one match late** (scenario 9): the find bar went to 91,500 instead of the selected 61,000.

### Why the index can drift

In [FindController::findString](https://github.com/WebKit/WebKit/blob/WebKit-7625.1.29.14.1/Source/WebKit/WebProcess/WebPage/FindController.cpp), WebKit keeps the index as a running counter, `m_foundStringMatchIndex`. Each step adds or subtracts one in `updateMatchIndex`. The index is recomputed from document order, through `Page::findTextMatches` and `indexForSelection`, only when the selection's bounds are empty at the start of a step; the found range itself never sets it. `indexForSelection` falls back to 0 when no frame has a range selection, and compares with strict tree order (its own FIXME notes the off-by-one for adjacent matches). So the counter drifts whenever a step lands somewhere other than one match further, or the recompute sees a selection that isn't the previous match, even though the selection, and so the page, are right.

What find-layer does between steps on the WebKit path: on reveal it leaves the block's text untouched; when the block scrolls into view it cuts the whole block (`splitText` and spacer inserts), then restores the selection's visible endpoints with `setBaseAndExtent` if WebKit left them behind. Row 5's block is cut at load, before any search. Whether either of these changes what Safari counts can't be told from here: there's no Safari on the Linux box, and Playwright's WebKit build doesn't run on it. The next run separates them:

- `&split=all` cuts every block at build, so nothing changes on reveal or scroll.
- `&cells=1` puts each row in one cell, so the layer makes no cuts at all.
- `?safari=1` now logs every client rect of the selection, whether its bounds were empty when Cmd+G was pressed (`boundsEmpty`), and each cut with whether its block held the selection (`split`).

If the index is still off with `cells=1`, the drift is WebKit's, and [ask 14](platform-asks.md#14-webkit-the-find-bars-index-should-follow-the-found-match) has a draft report. If it's right with `cells=1` and off otherwise, the cuts are the cause, and the fix belongs in the layer.

### The stray box

The yellow indicator is drawn from the selection's geometry (`FindIndicator` and the `selectionBounds` check in `FindController::drawRect`), while the overlay's white frames come from `TextMatch` markers. In Chromium with the WebKit path forced, the selection on row 5's match has one client rect on row 5. The next run logs Safari's rects at each step: an extra rect one row up points at the layer's DOM (the spacers before each cell, or the newline that shares a text node with the next row's ID); a single rect points at WebKit's indicator. `&cells=1` shows whether the box needs cut cells at all.

### The handoff

`Page::findString` always searches from the selection's start, but `Editor::rangeOfString` searches again from the selection's end when the found range exactly equals the selection. App search selected exactly the match, so a query that arrives whole, pasted or restored by the find bar from the last search, finds the selected match, sees it equal the selection, and moves on to the next. Typed letter by letter, each shorter prefix differs from the selection, so this is the likely cause rather than a proven one. 0.1.0 collapses the selection to a caret at the match's start when Cmd+F is pressed, in WebKit only. With a caret, WebKit's index recompute has no range selection and starts at 0, so the bar may show "1 of 3" on the second match. The next run records it.

## Third Mac run

Safari on macOS, 100,000 rows, against `release-fixes` (b6ac5bc).

**Passing:** order, wrap and Shift+Enter (6/6, index 1, 2, 3, 1, 3, 2 of 3) and the deep link.

**"n of m" after reveals: not reproduced.** The index was right in all three variants (default, `split=all` and `cells=1`) of the drawn, edges and row-start scenarios. The release-fixes changes most likely fixed it, probably by keeping blocks near their target size instead of letting them grow without limit; which change did it wasn't isolated. Ask 14 is marked not reproduced.

**The stray box is the layer's.** It shows by default and with `split=all`, and not with `cells=1`, where rows aren't cut. Before each cut cell sits a spacer, which was a zero-size `inline-block`. The likely cause: an atomic inline box with no height splits the text run, and WebKit's selection geometry for the text around it adds a rect at the box's own position, a line up from the match. That can't be confirmed without Safari. The spacer is now a plain empty inline, whose margin moves the cell as before but which adds no box of its own. The text nodes don't move. Chromium and Firefox give one rect either way. `spacer=box` on the test page brings back the old spacer for comparison.

**The handoff lands right, but the count starts at 1.** With the caret from 0.1.0, typed, pasted and prefilled queries all landed on 61,000, shown as "1 of 3"; the next Cmd+G went to 30,500 and the one after read "3 of 3". A caret is not a range selection, so `indexForSelection` returned 0, and from there the running counter and the cached match finder stepped from match 1.

The handoff now selects the character before the match's cell, the tab before it or the line break before the row, which `tab-size: 0` renders with no width. That is a range selection with empty bounds, so on opening the bar:

- `findString` sees empty bounds and recomputes the index with `indexForSelection`: the first match after the selection's end is the target, so "2 of 3".
- The search starts at the selection's start, the tab, and the first match after it is the target.
- The found range differs from the old selection, so WebKit doesn't skip it, and the next Cmd+G continues from the target's end to 91,500, "3 of 3".

A match in row 0's first cell has no break before it and keeps the caret. If the line break before a row gets a selection rect in Safari, first-cell matches count from the old index. `handoff=caret` and `handoff=full` on the test page bring back the v3 and v2 behavior for comparison. If the break selection doesn't count right either, the remaining ask is for WebKit to start a newly opened find bar's index at the selection rather than at 0.

## iOS Simulator run

Safari 27.2 in the iOS 27.2 Simulator on an iPhone 18 Pro, 100,000 rows, against `main` at 382af0a. Find was opened from the address bar ("Find “…”"), so the page sees no key events. iOS never puts Find's match in the selection; Safari scrolls to each match itself, including inside the list's scroll container.

**Passing on the branch:** the count ("1 of 3", "1 of 2"), order and wrap (30,500, 61,000, 91,500, then 30,500 again), the wrap back to a drawn row, and the deep link, which revealed and scrolled to row 87,437. At phone width the list is wider than the view, so Find also scrolls it sideways to reach a match at the end of a row, and it stays scrolled there.

**No highlight on revealed rows.** In the order scenario every match was counted, stepped in order and scrolled into view, but none was highlighted. `split=all` and `cells=1` were highlighted. iOS adds its active-match marker to the text node it found before the reveal; the layer then cut the revealed block on the next scroll, and `splitText()` left the marker behind. On iOS, a revealed block now stays uncut until it leaves the view; scrolling it out and back cuts it, and its highlight goes.

**Wrapping back to a drawn row didn't scroll.** In the drawn scenario, after Next to row 50,000, the next Next showed "1 of 2" but neither revealed row 5's block (no `beforematch`, though the block was hidden again by then) nor scrolled. It reproduced every time when nothing touched the page between steps, and never when each step was followed by an accessibility snapshot, which is why paced runs miss it. It didn't reproduce with `split=all` or `cells=1`, or on control pages without the layer that hide and show blocks the same way, with or without cut lines, tabs and spacers. Holding off the cuts of blocks shown during the step's smooth scroll fixed it. The layer waits one second after a reveal; a step that doesn't reveal anything, or a scroll that runs longer, still cuts blocks straight away, and whether those can break a later step wasn't tested. Both changes apply only where `navigator.maxTouchPoints` is above zero, so Safari on the Mac is unchanged.

**The stray box is WebKit's.** A match in a drawn row gets a darker band above its highlight by default, with `split=all`, with `spacer=box`, with spacers removed or without margins, and with tabs or line breaks moved, but not with `cells=1`. A page without the layer whose lines are three adjacent text nodes shows the same band, so it's [ask 15](platform-asks.md#15-webkit-ios-the-find-highlight-shouldnt-change-with-how-a-line-is-split-into-text-nodes).
