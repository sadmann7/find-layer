# Safari retest · find-layer v4

Two fixes from the third Mac run, plus one quick regression check. Use a normal Safari window on a Mac, 100% zoom, a wide window and **Begins with**, as before. Record the Safari and macOS versions. Allow about 10 minutes.

## Start the local copy

1. Unzip the archive. In Terminal, change to the folder containing `index.html` and run `python3 -m http.server 8765 --bind 127.0.0.1`.
2. Open each link below in the same tab, so saved results stay together. Check for **Safari diagnostics on · Self-scroll on** above the list.
3. Before each run, close the find bar with Esc. Avoid clicking in the list. Press Cmd+F, **type the query letter by letter**, then pause two seconds before the first Cmd+G. Wait for each step to settle before the next press.
4. For every press, write down the row reached (the ID minus one) **and the bar's "n of m"**.
5. Press **Finish scenario** after each run, even an incomplete one. Before switching to the next link, use **Show report** and copy it into your notes.

## A1. Order (regression)

[order](http://127.0.0.1:8765/?n=100000&scenario=order&safari=1): typing reaches 30,500 (1 of 3). Cmd+G: 61,000 (2 of 3) → 91,500 (3 of 3) → 30,500 (1 of 3). Cmd+Shift+G: 91,500 → 61,000. One press per step.

## B. Stray yellow box (scenario 3)

The cell spacers are now plain inlines. `spacer=box` brings back the old ones.

| Check | Link | Expected |
|---|---|---|
| B1. Default | [drawn](http://127.0.0.1:8765/?n=100000&scenario=drawn&safari=1) | Rows 5 → 50,000 → 5. One yellow box, on the word, at every step. Screenshot a row-5 step with the find bar. |
| B2. Old spacer | [drawn, spacer=box](http://127.0.0.1:8765/?n=100000&scenario=drawn&safari=1&spacer=box) | Same steps. The second box one line up should come back here, confirming the cause. |
| B3. One cell | [drawn, cells=1](http://127.0.0.1:8765/?n=100000&scenario=drawn&safari=1&cells=1) | Same steps; one box, as in the third run. |

## D. Handoff from app search, typed (scenario 9)

| Check | Link | Expected |
|---|---|---|
| D1. Default | [handoff](http://127.0.0.1:8765/?n=100000&scenario=handoff&safari=1) | Wait for the app to select 61,000. Press Cmd+F and type the query. 61,000 (2 of 3) → Cmd+G 91,500 (3 of 3) → Cmd+G 30,500 (1 of 3). |
| D2. Caret, as in v3 | [handoff, caret](http://127.0.0.1:8765/?n=100000&scenario=handoff&safari=1&handoff=caret) | Same steps. Expected to repeat v3: 61,000 (1 of 3), then 30,500. |

If Safari pre-fills the last query when the bar opens, note the row it jumps to before you type anything.

## Send back the evidence

Close find, click **Show report**, and copy each saved report, with your notes and screenshots. Stop the server with Ctrl+C.
