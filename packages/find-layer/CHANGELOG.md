# find-layer

## 0.3.0

### Minor Changes

- 6c82302: Use `find-layer/vue`, `find-layer/svelte`, `find-layer/solid`, or `find-layer/angular` to make custom lists, TanStack Virtual, and virtua searchable with the browser’s Find bar. Each binding follows the row count and removes the layer on unmount.
  
  The optional peers start at Vue 3.5, Svelte 5.61, Solid 1.9 or 2.0, and Angular 22.

## 0.2.0

### Minor Changes

- 224fc25: Add a `searchable` option that leaves cells out of the layer, keep one copy of the rows in app search, and cut shown rows in smaller idle steps so scrolling stays smooth while the find bar is open.

## 0.1.1

### Patch Changes

- ce74f49: Fix stray boxes in Safari's match highlight and Safari's find bar counting from the wrong match after app search.
