/** Whether find in page can search and reveal `hidden="until-found"` content in this browser. */
export function supportsUntilFound(): boolean {
  return (
    typeof HTMLElement !== "undefined" &&
    "onbeforematch" in HTMLElement.prototype
  )
}
