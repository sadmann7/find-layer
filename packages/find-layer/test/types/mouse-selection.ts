import { createTextLayer } from "find-layer"
import { mouseSelection } from "find-layer/mouse-selection"
import { createTanstackTextLayer } from "find-layer/tanstack-virtual"
import { useTextLayer } from "find-layer/react"

type Options = Parameters<typeof createTextLayer>[0]
type TanstackArgs = Parameters<typeof createTanstackTextLayer>

export const layer = (options: Options) =>
  createTextLayer({ ...options, selectable: mouseSelection })

export const tanstack = ([virtualizer, options]: TanstackArgs) =>
  createTanstackTextLayer(virtualizer, {
    ...options,
    selectable: mouseSelection,
  })

export const useList = (options: Parameters<typeof useTextLayer>[0]) =>
  useTextLayer({ ...options, selectable: mouseSelection })
