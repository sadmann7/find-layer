import * as React from "react"
import type { ListView } from "@/components/comparison-list"
import { useReachesHiddenRows } from "@/components/find-steps"
import { ReachStrip } from "@/components/reach-strip"
import { Switch } from "@/components/ui/switch"
import { formatNumber as format } from "@/lib/format-number"

interface DemoPaneProps {
  title: string
  unit: string
  count: number
  matches: number[]
  view: ListView | null
  firstView?: ListView
  hasRevealed: boolean
  isOn: boolean
  onSwitch: (isOn: boolean) => void
  onPick: (row: number) => void
  actions?: React.ReactNode
  children: React.ReactNode
}

export function DemoPane({
  title,
  unit,
  count,
  matches,
  view: liveView,
  firstView,
  hasRevealed,
  isOn,
  onSwitch,
  onPick,
  actions,
  children,
}: DemoPaneProps) {
  const view = liveView ?? firstView ?? null
  const supportsFind = useReachesHiddenRows()
  const drawn = matches.filter(
    (row) => view && row >= view.first && row < view.end,
  )
  const jump =
    hasRevealed && drawn.length > 0
      ? `Jumped to ${unit.slice(0, -1)} ${format(drawn[0] + 1)}`
      : undefined
  const limit = getLimit(unit, matches.length, drawn.length)
  const result = isOn ? jump : limit

  return (
    <section aria-label={title} className="flex min-h-0 min-w-0 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-4 border-b px-(--pad) py-3">
        <div className="min-w-0 max-sm:min-h-16">
          <h3 className="text-[15px] leading-[22px] font-semibold tracking-tight">
            {title}
          </h3>
          <p className="mt-0.5 text-sm tabular-nums">
            <span hidden={result !== undefined}>
              <span className="in-data-[until-found=false]:hidden">
                Find reaches all {format(count)} {unit}
              </span>
              <span className="hidden in-data-[until-found=false]:inline">
                {limit}
              </span>
            </span>
            <span role="status">{result}</span>
          </p>
        </div>
        <label className="flex h-9 shrink-0 cursor-pointer items-center gap-2.5 rounded-lg border bg-card px-3 text-sm font-medium has-focus-visible:border-transparent has-focus-visible:ring-2 has-focus-visible:ring-ring pointer-coarse:h-11">
          <span translate="no">find-layer</span>
          <span className="w-5 text-(--subtle) max-[359px]:hidden" aria-hidden>
            {isOn ? "on" : "off"}
          </span>
          <Switch
            className="focus-visible:border-transparent focus-visible:ring-0"
            checked={isOn}
            onCheckedChange={onSwitch}
          />
        </label>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="w-7 shrink-0 border-e p-1.5 sm:w-9 sm:p-2">
          <ReachStrip
            count={count}
            matches={matches}
            view={view}
            isFull={isOn && supportsFind}
            onPick={onPick}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-[60svh] supports-[height:round(1px,1px)]:h-[round(60svh,1px)] min-h-[340px] flex-col lg:h-auto lg:min-h-0 lg:flex-1">
            {children}
          </div>
          <div className="flex min-h-12 shrink-0 items-center justify-end gap-1 border-t px-(--pad) py-2 pointer-coarse:min-h-[61px]">
            <p
              className="me-auto text-[13px] text-(--subtle) tabular-nums max-sm:has-[~button+button]:hidden"
              aria-hidden
            >
              {view && (
                <React.Fragment key={liveView ? "live" : "first"}>
                  <span className="max-sm:hidden">Showing </span>
                  {view.end - view.first > 1 && (
                    <>
                      <span data-first-row suppressHydrationWarning>
                        {format(view.first + 1)}
                      </span>
                      –
                    </>
                  )}
                  {format(view.end)} of {format(count)}
                  <span className="max-sm:hidden"> {unit}</span>
                </React.Fragment>
              )}
            </p>
            {actions}
          </div>
        </div>
      </div>
    </section>
  )
}

function getLimit(unit: string, total: number, drawn: number) {
  if (drawn === total) return `Find reaches only the ${unit} on screen`
  if (total === 1) return "Find misses the match off screen"
  if (drawn === 0) return `Find misses all ${total} matches off screen`
  return `Find misses ${total - drawn} of ${total} matches off screen`
}
