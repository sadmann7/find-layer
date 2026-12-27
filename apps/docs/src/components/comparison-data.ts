export interface Field {
  key: "invoice" | "customer" | "due" | "status" | "amount"
  label: string
  isWideOnly?: boolean
}

export interface Example {
  name: string
  unit: string
  count: number
  term: string
  matches: number[]
  rowHeight: number
  fields?: Field[]
  getRow: (index: number) => string[]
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
  "Alder Print Co.",
  "Beacon Rentals",
  "Bramble Dairy",
  "Castellan Books",
  "Dunmore Paper",
  "Fenwick Tools",
  "Harbor & Pine",
  "Hollis Bakery",
  "Iyer Optics",
  "Juniper Health",
  "Kestrel Foods",
  "Marlow Studio",
  "Moreno Tiles",
  "Northgate Dental",
  "Okafor Textiles",
  "Ostrava Glass",
  "Palmetto Cycles",
  "Quarry Lane Law",
  "Redfern Farms",
  "Silva Coffee",
  "Solberg Timber",
  "Tanaka Ceramics",
  "Vega Logistics",
]
const paymentDays = [14, 30, 45, 60]
const months = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
]
const invoiceCount = 100_000
const issueDays = 350
const matchingInvoices = [30_500, 61_000, 91_500]
const matchingDetails = [
  { status: "Paid", cents: 486_000 },
  { status: "Refunded", cents: 127_550 },
  { status: "Overdue", cents: 1_234_075 },
]

const pad = (value: number, length = 2) => String(value).padStart(length, "0")

const dueDates = Array.from({ length: issueDays + 60 }, (_, day) => {
  const date = new Date(Date.UTC(2026, 0, 2 + day))
  return `${months[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}`
})

function getDueDate(index: number, days: number) {
  return dueDates[Math.floor((index * issueDays) / invoiceCount) + days]
}

function formatAmount(cents: number) {
  const dollars = String(Math.floor(cents / 100))
  return `$${dollars.replace(/\B(?=(\d{3})+$)/g, ",")}.${pad(cents % 100)}`
}

// Every load has to show the same rows, so this stands in for Math.random().
function hash(index: number, salt: number) {
  let value = Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(salt, 0x85ebca6b)
  value = Math.imul(value ^ (value >>> 15), 0x2c1b3c6d)
  value = Math.imul(value ^ (value >>> 12), 0x297a2d39)
  return (value ^ (value >>> 15)) >>> 0
}

function getStatus(share: number) {
  if (share < 78) return "Paid"
  return share < 92 ? "Overdue" : "Refunded"
}

function getInvoice(index: number) {
  const id = `INV-${pad(index + 1, 7)}`
  const match = matchingDetails[matchingInvoices.indexOf(index)]
  if (match)
    return [
      id,
      "Lindqvist Marine",
      getDueDate(index, 30),
      match.status,
      formatAmount(match.cents),
    ]
  const customer = hash(index, 1) % customers.length
  const size = hash(index, 3) / 2 ** 32
  return [
    id,
    customers[customer],
    getDueDate(index, paymentDays[customer % paymentDays.length]),
    getStatus(hash(index, 2) % 100),
    formatAmount(4500 + Math.floor(size * size * size * 74_000) * 25),
  ]
}

export const examples: Example[] = [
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
    count: invoiceCount,
    term: "Lindqvist",
    matches: matchingInvoices,
    rowHeight: 38,
    fields: [
      { key: "invoice", label: "Invoice" },
      { key: "customer", label: "Customer" },
      { key: "due", label: "Due date", isWideOnly: true },
      { key: "status", label: "Status", isWideOnly: true },
      { key: "amount", label: "Amount" },
    ],
    getRow: getInvoice,
  },
]
