export type Row = { id: string; customer: string; note: string; amount: string; status: string; city: string; email: string; owner: string; tag: string; group?: string; [k: string]: string | undefined }
const pick = <T,>(a: T[], i: number, k: number) => a[(i * k + (i >> 3)) % a.length]
const first = ["Ada", "Bruno", "Chloe", "Dario", "Emeka", "Farah", "Goran", "Hana", "Ivo", "Jun"]
const last = ["Lindqvist", "Okafor", "Marchetti", "Nakamura", "Petrov", "Silva", "Weber"]
const he = ["דנה כהן", "יוסי לוי", "מיכל ברק", "אורי שלום"]
const cities = ["Lisbon", "Osaka", "Lagos", "Turin", "Bergen", "Quito"]
const st = ["Paid", "Overdue", "Draft"]
export const COLS = [
  { key: "id", label: "Order", width: 110 }, { key: "customer", label: "Customer", width: 170 }, { key: "note", label: "Note", width: 230 },
  { key: "amount", label: "Amount", width: 120, right: true }, { key: "status", label: "Status", width: 110 }, { key: "city", label: "City", width: 130 },
  { key: "email", label: "Email", width: 250 }, { key: "owner", label: "Owner", width: 180 }, { key: "tag", label: "Tag", width: 150 },
] as { key: string; label: string; width: number; right?: boolean }[]
export function makeRow(i: number, rtl = false): Row {
  const f = pick(first, i, 7), l = pick(last, i, 5)
  const r: Row = {
    id: "ORD-" + String(i).padStart(5, "0"), customer: rtl ? pick(he, i, 3) : `${f} ${l}`,
    note: i % 4 ? "Ship with next batch" : "Leave at the side door and call the customer before arrival please",
    amount: ((i * 7919) % 90000 / 7 + 12).toFixed(2), status: pick(st, i, 1), city: pick(cities, i, 5),
    email: `${f}.${l}${i}@mail.test`.toLowerCase(), owner: `${pick(last, i, 3)} team`, tag: "t" + (i % 97),
  }
  if ([5, 2600, 4900].includes(i)) r.customer = rtl ? "זברה " + r.customer : "Zebrafish Ltd"
  if ([1500, 3300].includes(i)) r.tag = "quokka"
  if ([800, 4000].includes(i)) r.note = "Leave at the side door and call the walrus"
  if ([7, 1200, 3100].includes(i)) r.amount = "7777.70"
  return r
}
export function message(i: number) {
  const words = "the build finished after a long wait and the team shipped it to every region without a single alert going off".split(" ")
  const n = 4 + ((i * 37) % 60)
  let s = `m${i}`
  for (let k = 0; k < n; k++) s += " " + words[(i + k * 3) % words.length]
  if ([5, 1300, 2450].includes(i)) s += " zebrafish " + words.slice(0, 5).join(" ")
  return s
}
