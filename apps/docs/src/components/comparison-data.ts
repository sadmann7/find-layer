export interface Example {
  name: string
  unit: string
  count: number
  term: string
  matches: number[]
  rowHeight?: number
  fields?: string[]
  getRow: (index: number) => string[]
}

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
const matchingMessages: Record<number, string> = {
  226: "The trail starts just past the north gate. Look for the bluebird sign on the left.",
  531: "Is the bluebird trail open today?",
  864: "I left a map at the front desk. Follow the bluebird signs from the parking lot.",
}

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
const matchingLines = [14_201, 54_823, 93_045]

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
const matchingInvoices = [30_500, 61_000, 91_500]

const pad = (value: number, length = 2) => String(value).padStart(length, "0")

export const examples: Example[] = [
  {
    name: "Chat",
    unit: "messages",
    count: 1_000,
    term: "bluebird",
    matches: Object.keys(matchingMessages).map(Number),
    getRow: (i) => [
      i % 2 ? "Theo" : "Maya",
      matchingMessages[i] ?? messages[i % messages.length],
    ],
  },
  {
    name: "Logs",
    unit: "lines",
    count: 100_000,
    term: "watchdog",
    matches: matchingLines,
    rowHeight: 30,
    getRow: (i) => [
      `${pad((10 + Math.floor(i / 3600)) % 24)}:${pad(Math.floor(i / 60) % 60)}:${pad(i % 60)}`,
      ...(matchingLines.includes(i)
        ? ["WARN", "watchdog restart"]
        : events[i % events.length]),
    ],
  },
  {
    name: "Invoices",
    unit: "invoices",
    count: 100_000,
    term: "mangotrio",
    matches: matchingInvoices,
    rowHeight: 38,
    fields: ["Invoice", "Customer", "Note"],
    getRow: (i) => [
      `INV-${pad(i + 1, 7)}`,
      customers[i % customers.length],
      matchingInvoices.includes(i) ? "mangotrio" : notes[i % notes.length],
    ],
  },
]
