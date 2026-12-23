import { createRoot } from "react-dom/client"
import { useSyncExternalStore, type ReactNode } from "react"
import { mode, store, subscribe, t } from "./ctx"
export const useRows = () => { useSyncExternalStore(subscribe, () => store.version); return store.rows }
export const render = (el: HTMLElement, node: ReactNode) => createRoot(el).render(node)
/** What a cell shows: its text, nothing (the layer draws it), or text Find skips. */
export const T = ({ children }: { children: string }) => mode === "bare" ? <>{children}</> : mode === "ghost" ? <span {...({ inert: true } as any)}>{children}</span> : null
export const label = (s: string) => (mode === "layer" ? { "aria-label": s } : {})
export { t }
