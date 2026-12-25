<script setup lang="ts">
import { onMounted, ref, shallowRef } from "vue"
import { RecycleScroller } from "vue-virtual-scroller"
import "vue-virtual-scroller/dist/vue-virtual-scroller.css"
import { useTextLayer } from "find-layer/vue"

interface Order {
  id: string
  customer: string
  note: string
  tag: string
}

const props = defineProps<{ rows: Order[] }>()
const columns = "150px 300px 700px 300px"
const width = 1450
const list = ref()
const viewport = shallowRef<HTMLElement>()
const track = shallowRef<HTMLElement>()

onMounted(() => {
  viewport.value = list.value?.$el
  track.value =
    viewport.value?.querySelector<HTMLElement>(
      ".vue-recycle-scroller__item-wrapper",
    ) ?? undefined
  if (track.value) track.value.style.width = `${width}px`
})

useTextLayer({
  container: track,
  scrollElement: viewport,
  count: () => props.rows.length,
  rowHeight: 40,
  getText: (i) => {
    const { id, customer, note, tag } = props.rows[i]
    return [id, customer, note, tag]
  },
  columns,
  ariaHidden: true,
})
</script>

<template>
  <RecycleScroller
    ref="list"
    :items="props.rows"
    :item-size="40"
    key-field="id"
    style="height: 480px"
    v-slot="{ item }"
  >
    <div
      role="row"
      :aria-label="`${item.id}, ${item.customer}, ${item.note}, ${item.tag}`"
      :style="{ width: `${width}px`, height: '40px' }"
    />
  </RecycleScroller>
</template>
