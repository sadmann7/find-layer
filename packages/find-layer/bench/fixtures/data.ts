import { makeRows as createRows } from "../../site/data.ts"

export function makeRows(count: number) {
  return createRows(count, 0)
}
