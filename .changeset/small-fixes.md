---
"find-layer": patch
---

Fix several small bugs:

- The first in-app search works on sites whose security policy blocks blob workers. It used to fail and keep saying it was searching.
- A chat created in a hidden tab no longer logs a false warning about row heights, and still warns about real ones later.
- In Safari, Select All in a short chat copies every message when the first or last one is blank.
- A cell that holds only a right-to-left mark no longer flips a minus sign in the next cell.
- `getText` returning a number, or a cell that isn't a string, throws an error that says what's wrong.
- In development, `getRowSize` without `getRowStart` logs a warning.
