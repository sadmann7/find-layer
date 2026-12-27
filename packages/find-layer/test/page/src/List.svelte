<script>
  import { createVirtualizer } from "@tanstack/svelte-virtual"
  import { Virtualizer } from "virtua/svelte"
  import { createTanstackTextLayer, createTextLayer, createVirtuaTextLayer } from "../../../src/svelte/index.ts"
  import { dot, layerOptions } from "./shared.ts"

  let { kind, host, options, ready } = $props()
  let track = $state()
  let handle = $state()
  let count = $state(options.count)
  const common = layerOptions(options, () => track)
  const inputs = { ...common, count: () => count, scrollElement: () => host }
  const v = kind === "tanstack" ? createVirtualizer({
    count, getScrollElement: () => host, estimateSize: () => options.ROW,
  }) : null
  const layer = v ? createTanstackTextLayer(v, common)
    : kind === "virtua" ? createVirtuaTextLayer({ ...inputs, handle: () => handle }) : createTextLayer(inputs)

  function setCount(n) {
    count = n
    if (v) $v.setOptions({ count })
  }
  $effect(() => {
    if ($layer) ready($layer, setCount)
  })
</script>

<div id="track" bind:this={track} style:height={(v ? $v.getTotalSize() : count * options.ROW) + "px"}>
  {#if v}
    {#each $v.getVirtualItems() as item (item.key)}
      <div class="d" class:odd={item.index % 2} style:top={item.start + "px"} style:--dot={dot(item.index)}></div>
    {/each}
  {:else if kind === "virtua"}
    <Virtualizer bind:this={handle} scrollRef={host} data={Array.from({ length: count })} itemSize={options.ROW} onresize={() => $layer?.measure()}>
      {#snippet children(_, index)}
        <div class="dv" class:odd={index % 2} style:height={options.ROW + "px"} style:--dot={dot(index)}></div>
      {/snippet}
    </Virtualizer>
  {/if}
</div>
