<script>
  import { createTextLayer } from "../../src/svelte/index.ts"

  let { targets, options, ready } = $props()
  const layer = createTextLayer({
    ...options,
    container: () => $targets.container,
    scrollElement: () => $targets.scrollElement,
  })
  ready(() => $layer)
</script>
