"use client"

import * as React from "react"
import Link from "next/link"
import { Play, Square } from "lucide-react"
import {
  FindShortcut,
  Key,
  TermButton,
  TouchMenus,
} from "@/components/find-steps"
import { LayerSwitch } from "@/components/layer-switch"
import { LoadHold } from "@/components/load-hold"
import { Button } from "@/components/ui/button"
import { focusRing } from "@/lib/focus-ring"
import { loadSky } from "@/lib/sky"
import { createStarMap } from "@/lib/star-map"
import { cn } from "@/lib/utils"

const keySize = "px-2 align-[0.1em] text-base sm:text-lg"

type Hint =
  | "search"
  | "preview"
  | "next"
  | "off"
  | "back"
  | "failed"
  | "no-webgl"
  | null

interface StarMapProps {
  nav: React.ReactNode
  children: React.ReactNode
}

export function StarMap({ nav, children }: StarMapProps) {
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const points = React.useRef<HTMLCanvasElement>(null)
  const frame = React.useRef<HTMLDivElement>(null)
  const finder = React.useRef<HTMLDivElement>(null)
  const track = React.useRef<HTMLDivElement>(null)
  const panel = React.useRef<HTMLDivElement>(null)
  const [map, setMap] = React.useState<ReturnType<typeof createStarMap>>(null)
  const [isOn, setIsOn] = React.useState(true)
  const [hint, setHint] = React.useState<Hint>("search")

  React.useLayoutEffect(() => {
    if (isOn) return map?.addLayer()
  }, [map, isOn])

  React.useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function start() {
      const sky = await loadSky(signal).catch(() => null)
      if (signal.aborted) return
      if (!sky) return setHint("failed")
      const created = createStarMap({
        canvas: canvas.current!,
        points: points.current!,
        frame: frame.current!,
        finder: finder.current!,
        track: track.current!,
        sky,
        signal,
        onFind: (isFirstInFigure) => setHint(isFirstInFigure ? "next" : null),
        onPreviewEnd: () => setHint("search"),
      })
      setMap(created)
      if (!created) setHint("no-webgl")
    }
    void start()
    // Chrome focuses the page when Find closes. Firefox sends no event, and a phone’s Find arrow works either way.
    addEventListener(
      "focus",
      () => {
        if (matchMedia("(pointer: coarse)").matches) return
        setHint((hint) => (hint === "next" ? null : hint))
      },
      { signal },
    )
    return () => controller.abort()
  }, [])

  const hasFailed = hint === "failed" || hint === "no-webgl"
  const isLoading = !map && !hasFailed

  function onPreview() {
    if (hint === "preview") return map?.stopPreview()
    map?.playPreview(panel.current!.clientHeight)
    setHint("preview")
  }

  return (
    <>
      {isLoading && <LoadHold />}
      {/* Find starts at the top of the page, so the stars come before the page's own text. */}
      <div
        ref={frame}
        className="pointer-events-none absolute top-0 left-0 z-10 h-8 w-[520px] overflow-clip"
      >
        <div
          ref={finder}
          tabIndex={-1}
          data-finder
          className="size-full [scrollbar-width:none] overflow-x-hidden overflow-y-scroll outline-none [&::-webkit-scrollbar]:hidden"
        >
          <div
            ref={track}
            className="relative text-[17px] leading-8 font-semibold tracking-[-0.01em] text-white sm:text-[23px]"
          />
        </div>
      </div>
      <div
        className={cn(
          "absolute inset-0 opacity-0 transition-opacity duration-700",
          map && "opacity-100",
        )}
      >
        <canvas
          ref={canvas}
          role="img"
          aria-label="A map of the night sky"
          className="absolute inset-0 size-full cursor-grab touch-none select-none active:cursor-grabbing"
        />
        {/* A star's glow is cut off once its center leaves the canvas, so this one reaches past the edges. */}
        <canvas
          ref={points}
          aria-hidden
          className="pointer-events-none absolute -inset-10 h-[calc(100%+5rem)] w-[calc(100%+5rem)]"
        />
      </div>
      <div
        ref={panel}
        className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-4 bg-[linear-gradient(to_top,#05070dd9,transparent)] p-5 select-none sm:p-7"
      >
        <div
          data-loading={isLoading ? "" : undefined}
          className={cn(
            layers,
            "text-xl leading-relaxed font-semibold tracking-tight pointer-coarse:font-medium sm:text-[28px]",
          )}
        >
          <div role="status">
            <p className="shown-while-loading">Loading the stars…</p>
          </div>
          <Hints hint={hint} />
        </div>
        {!hasFailed && (
          <Button
            className={cn(
              "pointer-events-auto hidden h-11 gap-2 self-start bg-clip-border px-4 in-data-[touch-browser=x]:inline-flex",
              focusRing,
            )}
            disabled={!map || !isOn}
            onClick={onPreview}
          >
            {hint === "preview" ? (
              <Square className="fill-current" aria-hidden />
            ) : (
              <Play className="fill-current" aria-hidden />
            )}
            {hint === "preview" ? "Stop preview" : "Play a preview"}
          </Button>
        )}
        {children}
      </div>
      <div className="pointer-events-none absolute inset-x-0 top-0 flex h-14 items-center px-5 *:pointer-events-auto max-[345px]:px-3 sm:px-7">
        {nav}
        {!hasFailed && (
          // Chromium's find bar covers the top right corner of the page.
          <div className="ms-4 max-[345px]:ms-2 pointer-coarse:ms-auto">
            <LayerSwitch
              isOn={isOn}
              onSwitch={(next) => {
                setIsOn(next)
                setHint(next ? "back" : "off")
              }}
            />
          </div>
        )}
      </div>
    </>
  )
}

const openElsewhere = (
  <span className="hidden in-data-[touch-browser=x]:inline">
    X may not have Find. Open this page in your own browser to search the stars.
  </span>
)

const layers = "grid items-end *:col-start-1 *:row-start-1"

function Hints({ hint }: { hint: Hint }) {
  return (
    <div className={cn(layers, "hidden-while-loading")}>
      <div className="hidden in-data-[until-found=false]:block">
        <HintLine
          isShown={hint === "search" || hint === "off" || hint === "back"}
        >
          This browser’s Find can’t reach the stars. See{" "}
          <Link
            href="/docs/browser-support"
            className={cn(
              "pointer-events-auto rounded-sm underline underline-offset-4",
              focusRing,
            )}
          >
            browser support
          </Link>
          .
        </HintLine>
      </div>
      <div className="in-data-[until-found=false]:hidden">
        <HintLine isShown={hint === "search"}>
          {openElsewhere}
          <span className="in-data-[touch-browser=x]:hidden">
            <span className="pointer-coarse:hidden">
              Press{" "}
              <Key className={keySize}>
                <FindShortcut />
              </Key>{" "}
              and search for
            </span>
            <span className="hidden pointer-coarse:inline">
              Open <TouchMenus /> and search for
            </span>{" "}
            <TermButton
              term="Big Dipper"
              className="pointer-events-auto me-2 align-middle"
            />
          </span>
        </HintLine>
      </div>
      <div
        role="status"
        aria-atomic={false}
        className={cn(layers, "in-data-[until-found=false]:hidden")}
      >
        <HintLine isShown={hint === "off"}>
          <span className="whitespace-nowrap" translate="no">
            find-layer
          </span>{" "}
          is off, so Find can’t see the stars. Turn it back on
          <span className="in-data-[touch-browser=x]:hidden">
            , then retype the last letter
          </span>
          .
        </HintLine>
        <HintLine isShown={hint === "back"}>
          {openElsewhere}
          <span className="in-data-[touch-browser=x]:hidden">
            Find can see the stars again. Retype the last letter, or search for{" "}
            <TermButton
              term="Big Dipper"
              className="pointer-events-auto me-2 align-middle"
            />
          </span>
        </HintLine>
      </div>
      <div role="status">
        <HintLine isShown={hint === "preview"}>
          This is a preview.{" "}
          <span className="in-data-[until-found=false]:hidden">
            In your own browser, Find flies to each star.
          </span>
        </HintLine>
      </div>
      <HintLine isShown={hint === "next"}>
        <span className="pointer-coarse:hidden">
          Press <Key className={keySize}>Enter</Key> for the next star
        </span>
        <span className="hidden pointer-coarse:inline">
          Tap the down arrow for the next star
        </span>
      </HintLine>
      <HintLine isShown={hint === "failed"}>
        The stars didn’t load. Reload the page to try again.
      </HintLine>
      <HintLine isShown={hint === "no-webgl"}>
        This browser can’t draw the stars because WebGL is off.
      </HintLine>
    </div>
  )
}

function HintLine({
  isShown,
  children,
}: {
  isShown: boolean
  children: React.ReactNode
}) {
  return (
    <p
      className={cn(
        "duration-300 motion-reduce:transition-none",
        isShown
          ? "transition-opacity delay-200"
          : "invisible opacity-0 transition-[opacity,visibility]",
      )}
    >
      {children}
    </p>
  )
}
