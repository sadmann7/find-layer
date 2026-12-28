---
"find-layer": patch
---

In Firefox, a link to text such as `#:~:text=invoice` opens a hidden row in a React list that mounts while the page loads. Before, `useReactWindowTextLayer` missed the link, and `useVirtuaTextLayer` and `useTextLayer` could miss it, because they added their text after Firefox had stopped looking.
