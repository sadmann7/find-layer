---
"find-layer": minor
---

Support react-window lists that measure their rows. Pass the value from `useDynamicRowHeight` as `rowHeight` to `useReactWindowTextLayer`, as you do to `List`, and Find highlights the right spot as rows change height. With `wrap`, the layer also gives the list the heights of rows it hasn't drawn yet, unless you pass your own `setRowSize`. In any react-window list, `layer.measure()` now reads the row heights again, as the adapter's `refresh()` does. The error from calling `createReactWindowTextLayer` too early now says that the list has no element yet.
