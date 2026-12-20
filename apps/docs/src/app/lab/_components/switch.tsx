"use client"

import * as React from "react"
import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import { cn } from "@/lib/utils"

export function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "relative inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full border border-transparent bg-muted-foreground/60 p-0.5 transition-colors outline-none after:absolute after:-inset-2.5 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 data-checked:bg-foreground",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="size-[18px] rounded-full bg-background transition-transform duration-150 ease-out data-checked:translate-x-4 motion-reduce:transition-none" />
    </SwitchPrimitive.Root>
  )
}
