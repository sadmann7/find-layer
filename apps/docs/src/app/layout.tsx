import type { Metadata, Viewport } from "next"
import * as React from "react"
import { RootProvider } from "fumadocs-ui/provider/next"
import { GeistSans } from "geist/font/sans"
import { GeistMono } from "geist/font/mono"
import { ThemeColor } from "@/components/theme-color"
import "./globals.css"

const themeColors = {
  light: "#ffffff",
  dark: "#141415",
}

export const metadata: Metadata = {
  title: { default: "find-layer", template: "%s · find-layer" },
  description:
    "Let the browser find text in virtual lists, grids, chat logs, and canvas apps.",
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: themeColors.light },
    { media: "(prefers-color-scheme: dark)", color: themeColors.dark },
  ],
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${GeistSans.variable} ${GeistMono.variable}`}
    >
      <body className="font-sans antialiased">
        <RootProvider
          search={{ options: { type: "static" } }}
          theme={{ hotKey: false }}
        >
          <ThemeColor light={themeColors.light} dark={themeColors.dark} />
          {children}
        </RootProvider>
      </body>
    </html>
  )
}
