<script>
  import { untrack } from "svelte"
  import { createVirtualizer } from "@tanstack/svelte-virtual"
  import { Virtualizer } from "virtua/svelte"
  import { createTanstackTextLayer, createTextLayer, createVirtuaTextLayer } from "../../../src/svelte/index.ts"
  import { coreSizes, layerOptions, ROW, toStarts } from "./shared.ts"

  let { kind, mode, host, lines: initial, ready } = $props()
  let lines = $state.raw(untrack(() => initial))
  let track = $state()
  let handle = $state()
  const edits = []
  $effect.pre(() => {
    void lines
    for (const edit of edits.splice(0)) untrack(() => edit($layer))
  })
  const count = $derived(lines.length)
  const options = { ...layerOptions(mode, () => lines), container: () => track }
  const inputs = { ...options, count: () => count, scrollElement: () => host }
  const v = kind === "tanstack" ? createVirtualizer({
    count: untrack(() => count),
    getScrollElement: () => host,
    getItemKey: (i) => lines[i].id,
    estimateSize: () => ROW,
    overscan: 3,
  }) : null
  $effect(() => {
    const rows = lines
    if (v) untrack(() => $v.setOptions({ count: rows.length, getItemKey: (i) => rows[i].id }))
  })
  const layer = v ? createTanstackTextLayer(v, options)
    : kind === "virtua" ? createVirtuaTextLayer({ ...inputs, handle: () => handle })
    : createTextLayer({ ...inputs, ...coreSizes(mode, () => lines) })
  ready({
    layer: () => $layer,
    setLines(next, edit) {
      if (edit) edits.push(edit)
      lines = next
    },
  })
  function measure(node, _) {
    $v.measureElement(node)
    return { update: () => $v.measureElement(node) }
  }
</script>

{#snippet row(line)}
  <div class="text" data-id={line.id} style:height={line.size + "px"}>{mode === "wrap" ? line.text : ""}</div>
{/snippet}

<div id="track" bind:this={track} style:height={kind === "virtua" ? undefined : (v ? $v.getTotalSize() : toStarts(lines).at(-1)) + "px"}>
  {#if v}
    {#each $v.getVirtualItems() as item (item.key)}
      {#if lines[item.index]}
        <div use:measure={item.index} data-index={item.index} style:position="absolute" style:top={item.start + "px"} style:left="0" style:right="0">
          {@render row(lines[item.index])}
        </div>
      {/if}
    {/each}
  {:else if kind === "virtua"}
    <Virtualizer bind:this={handle} scrollRef={host} data={lines} getKey={(line) => line.id} onresize={() => $layer?.measure()}>
      {#snippet children(line)}
        {@render row(line)}
      {/snippet}
    </Virtualizer>
  {/if}
</div>
