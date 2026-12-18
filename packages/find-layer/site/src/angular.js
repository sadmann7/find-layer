// oxlint-disable-next-line import/no-unassigned-import -- Angular needs the JIT compiler before loading virtua.
import "@angular/compiler"
import {
  Component,
  ViewChild,
  computed,
  signal,
  afterRenderEffect,
} from "@angular/core"
import { bootstrapApplication } from "@angular/platform-browser"
import { injectVirtualizer } from "@tanstack/angular-virtual"
import { Virtualizer } from "virtua/angular"
import {
  injectTanstackTextLayer,
  injectTextLayer,
  injectVirtuaTextLayer,
} from "../../src/angular"
import { dot, layerOptions } from "./shared"

export async function mountList(kind, host, options) {
  const count = signal(options.count)
  let resolveLayer
  const mounted = new Promise((resolve) => {
    resolveLayer = resolve
  })
  class List {
    count = count
    data = computed(() => Array.from({ length: count() }))
    kind = kind
    dot = dot
    host = host
    height = options.ROW
    track
    handle
    virtualizer =
      kind === "tanstack" &&
      injectVirtualizer(() => ({
        count: count(),
        scrollElement: host,
        estimateSize: () => options.ROW,
      }))
    constructor() {
      const common = layerOptions(options, () => this.track)
      const props = { ...common, count, scrollElement: () => host }
      this.layer = this.virtualizer
        ? injectTanstackTextLayer(this.virtualizer, common)
        : kind === "virtua"
          ? injectVirtuaTextLayer({ ...props, handle: () => this.handle })
          : injectTextLayer(props)
      afterRenderEffect(() => {
        if (this.layer()) resolveLayer(this.layer())
      })
    }
  }
  ViewChild("track")(List.prototype, "track")
  ViewChild(Virtualizer)(List.prototype, "handle")
  Component({
    selector: "#scroller",
    imports: [Virtualizer],
    template: `
      <div id="track" #track [style.height.px]="virtualizer ? virtualizer.getTotalSize() : count() * height">
        @if (virtualizer) {
          @for (item of virtualizer.getVirtualItems(); track item.key) {
            <div class="d" [class.odd]="item.index % 2" [style.top.px]="item.start" [style.--dot]="dot(item.index)"></div>
          }
        } @else if (kind === 'virtua') {
          <div virtuaVirtualizer [data]="data()" [itemSize]="height" [scrollRef]="host" (resized)="layer()?.measure()">
            <ng-template let-index="index">
              <div class="dv" [class.odd]="index % 2" [style.height.px]="height" [style.--dot]="dot(index)"></div>
            </ng-template>
          </div>
        }
      </div>
    `,
  })(List)
  const app = await bootstrapApplication(List)
  return {
    scroller: host,
    layer: await mounted,
    setCount: count.set,
    destroy: () => app.destroy(),
  }
}
