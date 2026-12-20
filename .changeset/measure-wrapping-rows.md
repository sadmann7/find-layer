---
"find-layer": patch
---

Open and resize wrapping lists faster in Chromium and Firefox. When a single column has varying row heights, `groupSize: 1` and the default `split: "view"`, a hidden wrapper now groups rows until they scroll into view or Find reveals them. If you style those rows with `.fl-layer > .fl-group`, use `.fl-layer .fl-group` to match through the wrapper. Selectors that pick rows by position, such as `:nth-child()`, no longer match the same rows; mark the rows yourself instead.
