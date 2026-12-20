"use client"

import * as React from "react"
import { useTheme } from "next-themes"

export function ThemeColor({ light, dark }: { light: string; dark: string }) {
  const { resolvedTheme } = useTheme()

  React.useEffect(() => {
    if (resolvedTheme !== "light" && resolvedTheme !== "dark") return
    const color = resolvedTheme === "dark" ? dark : light
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
      meta.setAttribute("content", color)
    }
  }, [dark, light, resolvedTheme])

  return null
}
