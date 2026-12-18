import * as React from "react"

export const repository = "https://github.com/sadmann7/find-layer"

export function Brand() {
  return (
    <span className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight">
      <svg
        aria-hidden="true"
        viewBox="0 0 28 28"
        width="26"
        height="26"
        fill="currentColor"
      >
        <path d="m1 20 13 6 13-6-3-1.5L14 23 4 18.5z" />
        <path d="m1 14 13 6 13-6-3-1.5L14 17 4 12.5z" />
        <path
          d="m1 8 13 6 13-6-13-6z"
          fill="#ffd24c"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
      </svg>
      find-layer
    </span>
  )
}
