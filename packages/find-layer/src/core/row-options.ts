export function checkText(text: unknown, index: number) {
  if (!text || typeof text !== "object")
    throw new Error(
      `find-layer: getText returned ${text} for row ${index}. It has to return a string or an array of strings.`,
    )
}

export function cleanCell(text: string): string {
  if (typeof text !== "string")
    throw new Error(
      `find-layer: getText returned a cell with ${text}. Every cell has to be a string.`,
    )
  return text.replace(/[\t\n\r]/g, " ")
}
