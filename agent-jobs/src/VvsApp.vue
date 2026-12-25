<script setup lang="ts">
import { nextTick, onMounted, ref, shallowRef, watch } from "vue"
import { RecycleScroller, DynamicScroller, DynamicScrollerItem } from "vue-virtual-scroller"
import "vue-virtual-scroller/dist/vue-virtual-scroller.css"
import { useTextLayer } from "find-layer/vue"
import { wrapText } from "find-layer/wrap"
import { cells, cols, follow, has, labelOf, messages, mode, on, statusClass, store, subscribe, t } from "./ctx"
const chat = has("chat"), rows = shallowRef(store.rows), list = ref<any>(), scroller = shallowRef<HTMLElement>(), track = shallowRef<HTMLElement>()
const template = cols.map((c) => c.width + "px").join(" ")
const items = messages.map((text, i) => ({ id: "m" + i, text }))
const start = (i: number) => list.value?.getItemOffset?.(i) ?? 0
const size = (i: number) => list.value?.getItemSize?.(items[i], i) || 60
onMounted(async () => { await nextTick(); if (!on) return; scroller.value = document.querySelector<HTMLElement>(".vue-recycle-scroller")!; track.value = document.querySelector<HTMLElement>(".vue-recycle-scroller__item-wrapper")!; if (has("fix")) track.value.style.width = cols.reduce((a, c) => a + c.width, 0) + "px" })
const layer = useTextLayer(chat
  ? { container: track, scrollElement: scroller, count: () => items.length, wrap: wrapText, getText: (i: number) => messages[i], getRowClass: () => "bubble mtext", getRowStart: start, getRowSize: size, scrollToRow: (i: number) => list.value.scrollToItem(i, { align: "center" }), onReveal: has("poll") ? () => { const end = performance.now() + 1500; const tick = () => { layer.value?.measure(); if (performance.now() < end) requestAnimationFrame(tick) }; tick() } : undefined }
  : { container: track, scrollElement: scroller, count: () => rows.value.length, rowHeight: 40, getText: (i: number) => cells(rows.value[i]), columns: template, cellPadding: 12, ariaHidden: true })
subscribe(() => { rows.value = store.rows; nextTick(() => layer.value && follow(layer.value)) })
watch(() => list.value?.cacheSnapshot, () => nextTick(() => layer.value?.measure()))
setInterval(() => { t.layers = layer.value ? [layer.value] : [] }, 100)
t.list = list
t.glue = (i: number) => chat ? [Math.round(start(i)), Math.round(size(i))] : undefined
t.scrollTo = (i: number) => list.value.scrollToItem(i)
</script>
<template>
  <div data-root>
    <DynamicScroller v-if="chat" ref="list" class="grid" :items="items" :min-item-size="40" key-field="id" @resize="layer?.measure()" @update="layer?.measure()">
      <template #default="{ item, index, active }"><DynamicScrollerItem :item="item" :active="active" :data-index="index"><div class="msg" :data-id="item.id"><div class="bubble"><div class="mtext"><span v-if="mode === 'ghost'" inert>{{ item.text }}</span><template v-else>{{ item.text }}</template></div></div></div></DynamicScrollerItem></template>
    </DynamicScroller>
    <RecycleScroller v-else ref="list" class="grid" :items="rows" :item-size="40" key-field="id" v-slot="{ item }">
      <div class="row" role="row" :data-id="item.id" :style="{ gridTemplateColumns: template, height: '40px', lineHeight: '39px' }">
        <div v-for="c in cols" :key="c.key" role="gridcell" class="cell" :class="[c.right && 'right', c.key === 'status' && statusClass(item)]"><span v-if="mode === 'ghost'" inert>{{ labelOf(item, c.key) }}</span><template v-else-if="mode === 'bare'">{{ labelOf(item, c.key) }}</template></div>
      </div>
    </RecycleScroller>
  </div>
</template>
