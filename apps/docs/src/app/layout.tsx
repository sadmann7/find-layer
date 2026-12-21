import type { Metadata } from "next"
import * as React from "react"
import { RootProvider } from "fumadocs-ui/provider/next"
import { GeistSans } from "geist/font/sans"
import { GeistMono } from "geist/font/mono"
import "@/styles/globals.css"

export const metadata: Metadata = {
  title: { default: "find-layer", template: "%s · find-layer" },
  description:
    "Let the browser find text in virtual lists, grids, chat logs, and canvas apps.",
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
          {children}
        </RootProvider>
      </body>
    </html>
  )
}
