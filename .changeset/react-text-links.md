---
"find-layer": patch
---

In Firefox, a link to text such as `#:~:text=invoice` opens a hidden row in a React list that mounts while the page loads. Before, `useVirtuaTextLayer`, `useReactWindowTextLayer` and `useTextLayer` often added their text just after Firefox had stopped looking for it.
