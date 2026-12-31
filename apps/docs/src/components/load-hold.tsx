"use client"

import * as React from "react"
import { InlineScript } from "@/components/inline-script"
import { holdLoad } from "@/lib/before-paint"

// Chrome repeats a search typed too early once the page's load event fires, so this delays it until the text is in.
export function LoadHold() {
  React.useLayoutEffect(
    () => () => document.querySelector("[data-load-hold]")?.remove(),
    [],
  )
  return <InlineScript id="hold-load" html={`(${holdLoad})()`} />
}
