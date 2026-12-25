import "@angular/compiler"
import { Component, ViewChild, ElementRef, provideZonelessChangeDetection, ChangeDetectorRef, inject, Injector, signal } from "@angular/core"
import { bootstrapApplication } from "@angular/platform-browser"
import { CdkVirtualScrollViewport, ScrollingModule } from "@angular/cdk/scrolling"
import { createTextLayer } from "find-layer"
import { cells, cols, follow, labelOf, mode, on, statusClass, store, subscribe, t } from "../ctx"
const template = cols.map((c) => c.width + "px").join(" ")
@Component({
  selector: "app-orders", standalone: true, imports: [ScrollingModule],
  template: `<div data-root><cdk-virtual-scroll-viewport itemSize="40" class="grid" style="height:480px;contain:strict">
    <div *cdkVirtualFor="let r of rows(); templateCacheSize: 0" class="row" role="row" [attr.data-id]="r.id" [style.grid-template-columns]="template" style="height:40px;line-height:39px">
      @for (c of cols; track c.key) { <div role="gridcell" class="cell" [class.right]="c.right" [class]="c.key === 'status' ? status(r) : ''">@if (mode === 'ghost') {<span inert>{{ label(r, c.key) }}</span>} @else if (mode === 'bare') {{{ label(r, c.key) }}}</div> }
    </div></cdk-virtual-scroll-viewport></div>`,
})
class Orders {
  rows = signal(store.rows); cols = cols; template = template; mode = mode; label = labelOf; status = statusClass
  viewport!: CdkVirtualScrollViewport
  ngAfterViewInit() {
    t.scrollTo = (i: number) => this.viewport.scrollToIndex(i - 5)
    let layer: any
    subscribe(() => { this.rows.set(store.rows); setTimeout(() => layer && follow(layer)) })
    if (!on) return
    // glue:start
    setTimeout(() => {
      const el = this.viewport.elementRef.nativeElement as HTMLElement
      // The spacer has the full height, but it's 1px wide, so the layer needs its own track.
      const track = document.createElement("div")
      track.style.cssText = `position:absolute;top:0;inset-inline-start:0;pointer-events:none;width:${cols.reduce((a, c) => a + c.width, 0)}px;height:${store.rows.length * 40}px`
      el.append(track)
      layer = createTextLayer({ container: track, scrollElement: el, count: store.rows.length, rowHeight: 40, getText: (i) => cells(store.rows[i]), columns: template, cellPadding: 12, ariaHidden: true })
      t.layers = [layer]
      subscribe(() => (track.style.height = store.rows.length * 40 + "px"))
    }, 100)
    // glue:end
  }
}
ViewChild(CdkVirtualScrollViewport)(Orders.prototype, "viewport")
export const mount = (el: HTMLElement) => { el.innerHTML = "<app-orders></app-orders>"; return bootstrapApplication(Orders, { providers: [provideZonelessChangeDetection()] }).catch((e) => { console.error(e); t.problems.push(String(e)) }) }
