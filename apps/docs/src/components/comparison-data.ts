export interface Example {
  name: string
  unit: string
  count: number
  term: string
  matches: number[]
  rowHeight: number | "auto"
  fields?: string[]
  createRows: (example: Example) => (index: number) => string[]
  label: (cells: string[]) => string
}

export const examples: Example[] = [
  {
    name: "Chat",
    unit: "messages",
    count: 1_000,
    rowHeight: "auto",
    term: "bluebird",
    matches: [226, 531, 864],
    createRows: chat,
    label: ([author, message]) => `${author}: ${message}`,
  },
  {
    name: "Logs",
    unit: "lines",
    count: 100_000,
    rowHeight: 30,
    term: "watchdog",
    matches: [14_201, 54_823, 93_045],
    createRows: logs,
    label: (cells) => cells.join(", "),
  },
  {
    name: "Invoices",
    unit: "invoices",
    count: 100_000,
    term: "mangotrio",
    matches: [30_500, 61_000, 91_500],
    rowHeight: 38,
    fields: ["Invoice", "Customer", "Note"],
    createRows: invoices,
    label: ([id, customer, note]) =>
      `Invoice ${id}, customer ${customer}, note ${note}`,
  },
]

function chat({ count, matches, term }: Example) {
  const messages = [
    "Did you pick a spot for the team picnic?",
    "I was thinking of the park by the lake. There’s a covered area in case it rains.",
    "Perfect. I’ll book it.",
    "Should we bring the folding tables from the office or are there enough there?",
    "They have six big tables by the water.",
    "Great, I’ll bring the cooler.",
    "Can you send everyone a pin? The trail splits just past the footbridge.",
    "Just sent it.",
    "Thanks! I’ll grab some extra cups on the way.",
    "See you there!",
  ]
  const rows = Array.from(
    { length: count },
    (_, i) => messages[i % messages.length],
  )
  rows[matches[0]] =
    `The trail starts just past the north gate. Look for the ${term} sign on the left.`
  rows[matches[1]] = `Is the ${term} trail open today?`
  rows[matches[2]] =
    `I left a map at the front desk. Follow the ${term} signs from the parking lot.`
  return (i: number) => [i % 2 ? "Theo" : "Maya", rows[i]]
}

function logs({ matches, term }: Example) {
  const events = [
    ["INFO", "Server started"],
    ["INFO", "GET /health 200"],
    ["WARN", "Cache miss"],
    ["INFO", "GET /feed 200"],
    ["INFO", "Job queued"],
    ["ERROR", "Upload timed out"],
    ["WARN", "Retry in 5s"],
    ["INFO", "Upload complete"],
  ]
  const digits = Array.from({ length: 60 }, (_, i) =>
    String(i).padStart(2, "0"),
  )
  return (i: number) => {
    const hour = (10 + Math.floor(i / 3600)) % 24
    const minute = Math.floor(i / 60) % 60
    const time = `${digits[hour]}:${digits[minute]}:${digits[i % 60]}`
    const [level, message] = events[i % events.length]
    return matches.includes(i)
      ? [time, "WARN", `${term} restart`]
      : [time, level, message]
  }
}

function invoices({ matches, term }: Example) {
  const customers = [
    "Acme",
    "Globex",
    "Initech",
    "Umbrella",
    "Hooli",
    "Stark",
    "Wayne",
    "Tyrell",
  ]
  const notes = [
    "paid",
    "refund",
    "shipment",
    "pending",
    "order",
    "credit",
    "deposit",
  ]
  return (i: number) => [
    `INV-${String(i + 1).padStart(7, "0")}`,
    customers[i % customers.length],
    matches.includes(i) ? term : notes[i % notes.length],
  ]
}
