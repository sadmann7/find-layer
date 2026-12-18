// Shared test data for the prototypes: deterministic rows with planted tokens.
// Tokens are spelled so the page's own UI text never contains them.

const CUSTOMERS = ["Acme", "Globex", "Initech", "Umbrella", "Hooli", "Stark", "Wayne", "Tyrell"]
const WORDS = "alpha bravo cargo delta engine filter gamma harbor index jungle kernel ledger matrix nebula orbit packet quartz render signal tensor update vector widget yonder zenith invoice shipment customer order status pending refund warehouse".split(" ")

export function plantedTokens(n) {
  const at = (f) => Math.min(n - 1, Math.floor(n * f))
  return [
    { token: "kiwi" + "fruit", rows: [5, at(0.5)] },
    { token: "zebra" + "crossing", rows: [Math.min(n - 1, at(0.874) + 37)] },
    { token: "mango" + "trio", rows: [at(0.305), at(0.61), at(0.915)] },
    { token: "papaya" + "edge", rows: [0, n - 1] },
  ]
}

export function makeRows(n) {
  let seed = 7
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  const extra = new Map()
  for (const { token, rows } of plantedTokens(n)) for (const r of rows) extra.set(r, (extra.get(r) ? extra.get(r) + " " : "") + token)
  const rows = new Array(n)
  for (let i = 0; i < n; i++) {
    let note = ""
    for (let w = 0; w < 6; w++) note += WORDS[(rnd() * WORDS.length) | 0] + " "
    if (extra.has(i)) note += extra.get(i)
    rows[i] = {
      id: "INV-" + String(i + 1).padStart(7, "0"),
      customer: CUSTOMERS[i % CUSTOMERS.length],
      note: note.trim(),
    }
  }
  return rows
}
