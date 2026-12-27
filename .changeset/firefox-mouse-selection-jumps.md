---
"find-layer": patch
---

Make Firefox fast with thousands of matches open in lists with `mouseSelection`. With 100,000 matches, a jump to a far row took over a second and a half, and each frame while scrolling took about 185 ms. Such lists now keep their rows in shadow roots, as other Firefox lists already do. In Firefox, page styles for `.fl-group` and selectors for elements inside it no longer reach their text, and `getSelection().toString()` is empty when a selection crosses two blocks of about 1,000 rows. Copied text and `::selection` colors stay the same.
