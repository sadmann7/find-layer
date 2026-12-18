# Safari retest · find-layer v3

Three open issues from the second Mac run, plus two quick regression checks. Use a normal Safari window on a Mac, 100% zoom, a wide window and **Begins with**, as before. Record the Safari and macOS versions. Allow about 20 minutes.

## Start the local copy

1. Unzip the archive. In Terminal, change to the folder containing `index.html` and run `python3 -m http.server 8765 --bind 127.0.0.1`.
2. Open each link below in the same tab, so saved results stay together. Check for **Safari diagnostics on · Self-scroll on** above the list.
3. Before each run, close the find bar with Esc. Avoid clicking in the list. Press Cmd+F, **type the query letter by letter** (unless a step says paste), then pause two seconds before the first Cmd+G. Wait for each step to settle before the next press.
4. For every press, write down the row reached (the ID minus one) **and the bar's "n of m"**. The page can't read the bar, so your notes are the only record of the index.
5. Press **Finish scenario** after each run, even an incomplete one. Before switching to the next link, use **Show report** and copy it into your notes.

## A. Regression checks

| Check | Link | Expected |
|---|---|---|
| A1. Order | [order](http://127.0.0.1:8765/?n=100000&scenario=order&safari=1) | Three matches. Typing reaches 30,500 (1 of 3). Cmd+G: 61,000 (2 of 3) → 91,500 (3 of 3) → 30,500 (1 of 3). Cmd+Shift+G: 91,500 → 61,000. One press per step. |
| A2. Deep link | [deep link](http://127.0.0.1:8765/?n=100000&scenario=deep&safari=1&open=1#:~:text=zebracrossing) | Paste the full URL into a fresh tab, no Cmd+F. After five seconds, row 87,437 (INV-0087438) is visible with the word highlighted. |

## B. Stray yellow box (scenario 3)

| Check | Link | What to record |
|---|---|---|
| B1. Default | [drawn](http://127.0.0.1:8765/?n=100000&scenario=drawn&safari=1) | Rows 5 → 50,000 → 5. At each row-5 step: is there a second yellow box one line above the word? Does it stay after the animation? Take a screenshot including the find bar. |
| B2. No cut cells | [drawn, one cell](http://127.0.0.1:8765/?n=100000&scenario=drawn&safari=1&cells=1) | Same steps. Each row is one cell here, so the layer makes no cuts. Is the second box still there? |

The report logs every client rect of the selection at each step (`rects` in `frame` events). Keep both reports.

## C. "n of m" after reveals (scenarios 3, 4 and 7)

Run each scenario in the three variants and record the bar's "n of m" at every press.

| Scenario | Default | All blocks cut at build | No cuts |
|---|---|---|---|
| C1. Match already on screen: rows 5 → 50,000 → 5, expect 1 of 2 → 2 of 2 → 1 of 2 | [default](http://127.0.0.1:8765/?n=100000&scenario=drawn&safari=1) (or reuse B1's notes) | [split=all](http://127.0.0.1:8765/?n=100000&scenario=drawn&safari=1&split=all) | (reuse B2's notes) |
| C2. First and last rows: 0 → 99,999 → 0, expect 1 of 2 → 2 of 2 → 1 of 2 | [default](http://127.0.0.1:8765/?n=100000&scenario=edges&safari=1) | [split=all](http://127.0.0.1:8765/?n=100000&scenario=edges&safari=1&split=all) | [cells=1](http://127.0.0.1:8765/?n=100000&scenario=edges&safari=1&cells=1) |
| C3. Start of a row: 61,009 → 61,010 → 61,011 → 61,010, expect 1 → 2 → 3 → 2 of 10 | [default](http://127.0.0.1:8765/?n=100000&scenario=cellstart&safari=1) | [split=all](http://127.0.0.1:8765/?n=100000&scenario=cellstart&safari=1&split=all) | [cells=1](http://127.0.0.1:8765/?n=100000&scenario=cellstart&safari=1&cells=1) |

How the results are read: off in all three variants means WebKit's index; right with `cells=1` but off otherwise means the layer's cuts; right with `split=all` but off by default means cuts made during reveal and scrolling. The report's `shortcut` events say whether the selection's bounds were empty at each press (`boundsEmpty`), and `split` events show cuts to the block holding the selection.

## D. Handoff from app search (scenario 9)

[handoff](http://127.0.0.1:8765/?n=100000&scenario=handoff&safari=1)

1. Wait for the app to select 61,000. Press Cmd+F and **type** the query. Record the row and "n of m" after typing, then after each of two Cmd+G presses. Expected rows: 61,000 → 91,500 → 30,500. The index may read 1 of 3 on 61,000; record what it shows.
2. Reload the link, wait for the app's selection again, press Cmd+F and **paste** the query in one go. Record the same.
3. If Safari pre-fills the last query when Cmd+F opens the bar, note the row it jumps to before you type anything.

## Send back the evidence

Close find, click **Show report**, and copy each saved report, with your notes and screenshots. Stop the server with Ctrl+C.
