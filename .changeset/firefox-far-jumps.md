---
"find-layer": patch
---

Jump and scroll quickly in Firefox while Find has thousands of matches open. The layer now keeps its blocks of rows in small shadow roots there, except in lists with `selectable`, one row per block or wrapped text. Inherited styles and padding on `.fl-group` still apply in Firefox, but its other styles, `::selection` colors and selectors for elements inside a block no longer reach the text, and `layer.element.textContent` is empty.
