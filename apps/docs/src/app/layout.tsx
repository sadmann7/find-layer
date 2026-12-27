import type { Metadata } from "next"
import * as React from "react"
import { RootProvider } from "fumadocs-ui/provider/next"
import localFont from "next/font/local"
import { markBrowser } from "@/lib/before-paint"
import { openGraph, siteName, siteUrl } from "@/lib/site"
import "@/styles/globals.css"

// The geist package always swaps late fonts in, which moves the text.
const geistSans = localFont({
  src: "../../node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2",
  variable: "--font-geist-sans",
  weight: "100 900",
  display: "optional",
})

const geistMono = localFont({
  src: "../../node_modules/geist/dist/fonts/geist-mono/GeistMono-Variable.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
  display: "optional",
  adjustFontFallback: false,
  fallback: [
    "ui-monospace",
    "SFMono-Regular",
    "Roboto Mono",
    "Menlo",
    "Monaco",
    "Liberation Mono",
    "DejaVu Sans Mono",
    "Courier New",
    "monospace",
  ],
})

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.VERCEL_ENV === "preview"
      ? `https://${process.env.VERCEL_URL}`
      : siteUrl,
  ),
  title: { default: siteName, template: `%s · ${siteName}` },
  description:
    "Let the browser find text in virtual lists, grids, chat logs, and canvas apps.",
  openGraph,
  twitter: { card: "summary_large_image", creator: "@sadmann17" },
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
      className={`${geistSans.variable} ${geistMono.variable}`}
    >
      <body className="font-sans antialiased">
        <script dangerouslySetInnerHTML={{ __html: `(${markBrowser})()` }} />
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
