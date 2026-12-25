<script setup lang="ts">
import { onMounted, ref, shallowRef } from "vue"
import { DynamicScroller, DynamicScrollerItem } from "vue-virtual-scroller"
import "vue-virtual-scroller/dist/vue-virtual-scroller.css"
import { useTextLayer } from "find-layer/vue"
import { wrapText } from "find-layer/wrap"

interface Message {
  id: string
  text: string
}

const props = defineProps<{ messages: Message[] }>()
const list = ref()
const viewport = shallowRef<HTMLElement>()
const track = shallowRef<HTMLElement>()

onMounted(() => {
  viewport.value = list.value?.$el
  track.value =
    viewport.value?.querySelector<HTMLElement>(
      ".vue-recycle-scroller__item-wrapper",
    ) ?? undefined
})

const layer = useTextLayer({
  container: track,
  scrollElement: viewport,
  count: () => props.messages.length,
  wrap: wrapText,
  getText: (i) => props.messages[i].text,
  getRowClass: () => "bubble message-text",
  getRowStart: (i) => list.value?.getItemOffset(i) ?? 0,
  getRowSize: (i) => list.value?.getItemSize(props.messages[i], i) || 60,
  scrollToRow: (i) => list.value?.scrollToItem(i, { align: "center" }),
  onReveal: measureWhileFindScrolls,
})

let measureUntil = 0

function measureWhileFindScrolls() {
  layer.value?.measure()
  const isMeasuring = performance.now() < measureUntil
  measureUntil = performance.now() + 1500
  if (isMeasuring) return
  function step() {
    layer.value?.measure()
    if (performance.now() < measureUntil) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}
</script>

<template>
  <DynamicScroller
    ref="list"
    :items="props.messages"
    :min-item-size="40"
    key-field="id"
    style="height: 480px"
    @resize="layer?.measure()"
  >
    <template #default="{ item, index, active }">
      <DynamicScrollerItem :item="item" :active="active" :data-index="index">
        <article class="message">
          <div class="bubble">
            <div class="message-text">{{ item.text }}</div>
          </div>
        </article>
      </DynamicScrollerItem>
    </template>
  </DynamicScroller>
</template>
