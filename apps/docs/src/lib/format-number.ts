const number = new Intl.NumberFormat("en-US")

export function formatNumber(value: number) {
  return number.format(value)
}
