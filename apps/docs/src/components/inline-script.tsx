"use client"

interface InlineScriptProps {
  id: string
  html: string
}

export function InlineScript({ id, html }: InlineScriptProps) {
  return (
    <script
      id={id}
      // React warns about runnable scripts it creates in the browser, where they never run.
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
