// oxlint-disable-next-line import/no-unassigned-import -- Angular needs the JIT compiler before loading virtua.
import "@angular/compiler"
import {
  Component,
  ViewChild,
  afterEveryRender,
  computed,
  effect,
  signal,
  untracked,
  type ElementRef,
} from "@angular/core"
import { createApplication } from "@angular/platform-browser"
import { injectVirtualizer } from "@tanstack/angular-virtual"
import { Virtualizer } from "virtua/angular"
import type { TextLayer } from "find-layer"
import {
  injectTanstackTextLayer,
  injectTextLayer,
  injectVirtuaTextLayer,
} from "../../../src/angular/index.ts"
import {
  coreSizes,
  layerOptions,
  ROW,
  toStarts,
  type Edit,
  type Line,
  type ListProps,
  type Log,
} from "./shared.ts"

export async function mountLog(props: ListProps): Promise<Log> {
  const { kind, mode, host } = props
  const lines = signal(props.lines)
  const edits: Edit[] = []
  let read!: () => TextLayer | null
  class List {
    lines = lines
    kind = kind
    isDrawn = mode === "wrap"
    host = host
    track?: ElementRef<HTMLElement>
    handle?: import("../../../src/adapters/virtua.ts").VirtuaHandle
    trackBy = (line: Line) => line.id
    virtualizer =
      kind === "tanstack" &&
      injectVirtualizer(() => {
        const rows = lines()
        return {
          count: rows.length,
          scrollElement: host,
          getItemKey: (i: number) => rows[i].id,
          estimateSize: () => ROW,
          overscan: 3,
        }
      })
    height = computed(() =>
      kind === "virtua"
        ? null
        : this.virtualizer
          ? this.virtualizer.getTotalSize()
          : toStarts(lines()).at(-1),
    )
    readonly layer: () => TextLayer | null
    constructor() {
      effect(() => {
        lines()
        for (const edit of edits.splice(0)) untracked(() => edit(read()!))
      })
      const options = {
        ...layerOptions(mode, lines),
        container: () => this.track,
      }
      const inputs = {
        ...options,
        count: computed(() => lines().length),
        scrollElement: () => host,
      }
      this.layer = this.virtualizer
        ? injectTanstackTextLayer(this.virtualizer, options)
        : kind === "virtua"
          ? injectVirtuaTextLayer({ ...inputs, handle: () => this.handle })
          : injectTextLayer({ ...inputs, ...coreSizes(mode, lines) })
      read = this.layer
      afterEveryRender(() => {
        if (this.virtualizer)
          for (const el of host.querySelectorAll<HTMLElement>(".row"))
            this.virtualizer.measureElement(el)
      })
    }
  }
  ViewChild("track")(List.prototype, "track")
  ViewChild(Virtualizer)(List.prototype, "handle")
  Component({
    selector: "log-list",
    imports: [Virtualizer],
    template: `
      <div id="track" #track [style.height.px]="height()">
        @if (virtualizer) {
          @for (item of virtualizer.getVirtualItems(); track item.key) {
            <div class="row" [attr.data-index]="item.index" [style]="'position:absolute;left:0;right:0'" [style.top.px]="item.start">
              <div class="text" [attr.data-id]="lines()[item.index].id" [style.height.px]="lines()[item.index].size">{{ isDrawn ? lines()[item.index].text : '' }}</div>
            </div>
          }
        } @else if (kind === 'virtua') {
          <div virtuaVirtualizer [data]="lines()" [scrollRef]="host" (resized)="layer()?.measure()">
            <ng-template let-line>
              <div class="text" [attr.data-id]="line.id" [style.height.px]="line.size">{{ isDrawn ? line.text : '' }}</div>
            </ng-template>
          </div>
        }
      </div>
    `,
  })(List)
  const app = await createApplication()
  app.bootstrap(List, host.appendChild(document.createElement("div")))
  return {
    layer: () => read(),
    change(next, edit, order) {
      if (order === "layer") edit(read()!)
      if (order === "effect") edits.push(edit)
      lines.set(next)
      if (order === "rows") edit(read()!)
    },
    destroy: () => app.destroy(),
  }
}
