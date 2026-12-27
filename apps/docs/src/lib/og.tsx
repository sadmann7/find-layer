import * as React from "react"
import { siteName } from "@/lib/site"

export const ogImageSize = { width: 1200, height: 630 }

export function OgImage({
  title,
  description,
}: {
  title: string
  description?: string
}) {
  return (
    <div
      tw="flex h-full w-full flex-col justify-between bg-[#191919] px-[64px] pt-[60px] pb-[64px] text-white"
      style={{ fontFamily: "Geist" }}
    >
      <div tw="flex items-center">
        <svg width="52" height="52" viewBox="0 0 28 28" fill="white">
          <path d="m1 20 13 6 13-6-3-1.5L14 23 4 18.5z" />
          <path d="m1 14 13 6 13-6-3-1.5L14 17 4 12.5z" />
          <path fill="#ffd24c" d="m1 8 13 6 13-6-13-6z" />
        </svg>
        <span tw="ml-[14px] text-[40px] font-semibold tracking-[-1.2px]">
          {siteName}
        </span>
      </div>
      <div tw="flex flex-col items-start">
        <div tw="flex rounded-[12px] bg-[#ffd24c] pr-[16px] pl-[28px] pt-[14px] pb-[20px] text-[96px] leading-[100px] font-semibold tracking-[-4.3px] text-[#261b03]">
          {/* The renderer spaces words without kerning, which leaves wide gaps between them. */}
          {title.length > 22 ? title : title.replaceAll(" ", "\u00a0")}
        </div>
        {description && (
          <div
            tw="mt-[36px] flex w-[1000px] text-[40px] leading-[54px] tracking-[-0.4px] text-[#c9c9cf]"
            style={{ textWrap: "balance" }}
          >
            {description}
          </div>
        )}
      </div>
    </div>
  )
}
