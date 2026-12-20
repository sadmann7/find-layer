"use client"

import * as React from "react"
import { useTheme } from "next-themes"

export function ThemeColor({ light, dark }: { light: string; dark: string }) {
  const { resolvedTheme } = useTheme()

  React.useEffect(() => {
    if (resolvedTheme !== "light" && resolvedTheme !== "dark") return
    const color = resolvedTheme === "dark" ? dark : light
    function sync() {
      for (const meta of document.querySelectorAll('meta[name="theme-color"]'))
        if (meta.getAttribute("content") !== color)
          meta.setAttribute("content", color)
    }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(document.head, { childList: true })
    return () => observer.disconnect()
  }, [dark, light, resolvedTheme])

  return null
}
