/** Whether find in page can search and reveal `hidden="until-found"` content in this browser. */
export function supportsUntilFound(): boolean {
  return (
    typeof HTMLElement !== "undefined" &&
    "onbeforematch" in HTMLElement.prototype
  )
}

/** Only Blink has ::search-text, and unlike navigator.userAgentData it's also there on plain-http pages. */
export function isBlinkFind(win: Window & typeof globalThis): boolean {
  return (
    supportsUntilFound() &&
    win.navigator.vendor !== "Apple Computer, Inc." &&
    !!win.CSS?.supports?.("selector(::search-text)")
  )
}
