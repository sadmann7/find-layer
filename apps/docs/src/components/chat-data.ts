export interface Message {
  id: string
  isMine: boolean
  text: string
}

export const chatTerm = "blue heron"
export const chatCount = 4_000
/** The one message that holds `chatTerm`. */
export const chatMatch = 1_182

type Exchange = [ask: string, reply: string]

interface Part {
  name: string
  file: string
  table: string
  field: string
}

const parts: Part[] = [
  ["booking form", "booking-form", "bookings", "guests"],
  ["price table", "price-table", "prices", "season"],
  ["calendar", "calendar", "slots", "starts_at"],
  ["waitlist", "waitlist", "waitlist", "position"],
  ["receipt email", "receipt-email", "receipts", "sent_at"],
  ["refund page", "refund-page", "refunds", "amount"],
  ["guide schedule", "guide-schedule", "shifts", "guide_id"],
  ["gift card page", "gift-cards", "gift_cards", "balance"],
  ["photo gallery", "photo-gallery", "photos", "caption"],
  ["search page", "search-page", "tours", "title"],
  ["account page", "account-page", "accounts", "phone"],
  ["weather notice", "weather-notice", "notices", "wind_speed"],
  ["group booking page", "group-bookings", "groups", "size"],
  ["review form", "review-form", "reviews", "rating"],
  ["equipment list", "equipment-list", "equipment", "condition"],
  ["check-in screen", "check-in", "check_ins", "arrived_at"],
  ["tour page", "tour-page", "tours", "duration"],
  ["discount code box", "discount-codes", "discounts", "expires_at"],
  ["daily report", "daily-report", "reports", "total"],
].map(([name, file, table, field]) => ({ name, file, table, field }))

const code = (language: string, ...lines: string[]) =>
  `\`\`\`${language}\n${lines.join("\n")}\n\`\`\``

const topics: ((part: Part) => Exchange)[] = [
  ({ name, file }) => [
    `The ${name} takes about three seconds to open. Where should I start?`,
    `Measure it before changing anything. Open the **Network** panel, reload, and sort by time.\n\n${code("sh", "pnpm build", `pnpm start --page ${file}`)}\n\nIf one request takes most of the time, fix that query first. If there are many small ones, load them together.`,
  ],
  ({ name, field }) => [
    `Can the ${name} remember what people typed if they leave the page?`,
    `Yes. Save a draft as they type and clear it once they submit.\n\n${code("ts", `const draft = { ${field}: input.value }`, 'sessionStorage.setItem("draft", JSON.stringify(draft))')}\n\n\`sessionStorage\` lasts until the tab closes, so a shared computer won’t show it to the next person.`,
  ],
  ({ name }) => [
    `What should the ${name} say when there’s nothing to show?`,
    `Say what’s missing and what to do next, in one sentence each. Skip the illustration. People who land there want to get on with it.`,
  ],
  ({ table, field }) => [
    `Which index do I need for sorting ${table} by ${field}?`,
    `One on the column you sort by, with \`id\` second so ties keep a steady order.\n\n${code("sql", `create index ${table}_${field}_idx`, `  on ${table} (${field}, id);`)}`,
  ],
  ({ name }) => [
    `Someone on a phone says the ${name} jumps while it loads.`,
    `Something above it gets its height late. The usual causes:\n\n- An image without \`width\` and \`height\`.\n- A web font that is wider than the fallback.\n- A banner added after the first paint.\n\nSet the image sizes first. That fixes most of it.`,
  ],
  ({ table, field }) => [
    `How do I add ${field} to ${table} without downtime?`,
    `Do it in three releases:\n\n1. Add the column and allow empty values.\n2. Write to it from the app, then fill in the old rows.\n3. Require a value once every row has one.\n\n${code("sql", `alter table ${table}`, `  add column ${field} text;`)}`,
  ],
  ({ name }) => [
    `Is it worth writing a test for the ${name}?`,
    `Write one for the path people use every day, and one for each bug you’ve already fixed. Leave the layout to a screenshot.`,
  ],
  ({ name, file }) => [
    `Two people edited the ${name} at once and one lost their changes.`,
    `Send the version you loaded with every save, and refuse the save if it’s out of date.\n\n${code("ts", "if (saved.version !== sent.version) {", '  return { error: "Someone else changed this." }', "}")}\n\nPut the check in \`${file}.server.ts\`, next to the write, so nothing can skip it.`,
  ],
  ({ name }) => [
    `Can you use the ${name} with only a keyboard?`,
    `Mostly. **Tab** reaches every control, but focus is lost when the dialog closes. Send it back to the button that opened it.`,
  ],
  ({ table }) => [
    `The ${table} export stops at a thousand rows.`,
    `That’s the page size, not the export. Read one page at a time and keep going until a page comes back short.\n\n${code("ts", "let page = await read(0)", "while (page.length === 1000) {", "  write(page)", "  page = await read(page.at(-1).id)", "}", "write(page)")}`,
  ],
  ({ name }) => [
    `Should the ${name} have its own page or open in a dialog?`,
    `Give it a page. People will want to link to it, open it in a new tab and go back. A dialog suits a short question with one answer.`,
  ],
  ({ name, field }) => [
    `The ${name} accepts an empty ${field}. Where do I check for that?`,
    `In both places. The browser check is for the person filling it in, and the server check is for everything else.\n\n${code("ts", `if (!form.${field}) {`, `  errors.${field} = "Fill this in to continue."`, "}")}`,
  ],
  ({ name }) => [
    `Dates in the ${name} are a day off for some people.`,
    `The date is saved as midnight UTC, then shown in local time. West of London that’s still the day before.\n\nSave a plain date such as \`2026-04-18\` when the time doesn’t matter.`,
  ],
  ({ name }) => [
    `How many decimals should the ${name} show?`,
    `None for whole amounts, two for the rest, and the same rule in every row. Line the numbers up on the right so they’re easy to compare.`,
  ],
  ({ file }) => [
    `Can I delete ${file}-old.tsx? I don’t think anything uses it.`,
    `Check first:\n\n${code("sh", `git grep "${file}-old"`)}\n\nIf nothing comes back, delete it. It stays in the history if you ever want it.`,
  ],
  ({ name }) => [
    `The ${name} is hard to read in dark mode.`,
    `The gray text is too close to the background. Aim for a contrast of at least **4.5 to 1**, and check the hover and disabled states too.`,
  ],
  ({ table }) => [
    `We got the same row in ${table} twice from one click.`,
    `The button was pressed again before the first request came back. Turn it off while saving, and make the server ignore repeats:\n\n${code("sql", `alter table ${table}`, "  add unique (request_id);")}`,
  ],
]

const plan: Exchange[] = [
  [
    "What should we do if a release breaks bookings?",
    "Go back first and look for the cause later. Keep the steps short enough to follow on a phone:\n\n1. Turn off new bookings.\n2. Put the last release back.\n3. Check one booking from start to finish.\n4. Turn bookings on again.",
  ],
  [
    `That works. Let’s call this rollback plan ${chatTerm} so I can find it later.`,
    `Saved under that name. The whole plan is two commands:\n\n${code("sh", "./bookings.sh pause", "./release.sh back --check --resume")}\n\nRun it from any laptop with deploy access.`,
  ],
]

const latest: Exchange[] = [
  [
    "Can you give me a command that lists today’s bookings?",
    `This prints the time, the tour and the number of guests:\n\n${code("sh", "./bookings.sh list --today")}\n\nAdd \`--csv\` to open it in a spreadsheet.`,
  ],
  [
    "Where’s the rollback plan? We wrote it weeks ago.",
    "It’s about 2,800 messages up. We gave it a name, so you can search for it.",
  ],
]

function getExchange(index: number): Exchange {
  const planned = plan[index - chatMatch / 2 + 1]
  if (planned) return planned
  const recent = latest[index - chatCount / 2 + latest.length]
  if (recent) return recent
  return topics[index % topics.length](parts[index % parts.length])
}

export function createMessages(): Message[] {
  return Array.from({ length: chatCount / 2 }, (_, index) =>
    toMessages(getExchange(index), index * 2),
  ).flat()
}

export function toMessages([ask, reply]: Exchange, first: number): Message[] {
  return [
    { id: String(first), isMine: true, text: ask },
    { id: String(first + 1), isMine: false, text: reply },
  ]
}

const streamed: Exchange[] = [
  [
    "Write a checklist I can print for the front desk.",
    `Here’s one that fits on a single page.\n\n**Before opening**\n\n1. Check the wind forecast and the water level.\n2. Count the life jackets, and set aside any with a broken buckle.\n3. Print the list of guests:\n\n${code("sh", "./bookings.sh list --today --print")}\n\n**When a group arrives**\n\n- Tick off each name and ask about injuries.\n- Match the jackets to the guests before anyone goes to the dock.\n- Tell the guide if the group is smaller than booked.\n\n**After closing**\n\n- Rinse the paddles and hang the jackets up to dry.\n- Write down anything that needs a repair, with the number painted on the boat.\n- Lock the shed and send the day’s total.\n\nKeep a copy by the phone, so whoever answers can help with changes.`,
  ],
  [
    "How do I send a reminder the day before a tour?",
    `Run a job every morning that looks for tours starting the next day.\n\n${code("ts", "const tours = await findTours({ day: tomorrow() })", "", "for (const tour of tours) {", "  if (tour.remindedAt) continue", "  await sendReminder(tour)", "  await markReminded(tour)", "}")}\n\nThree things to watch for:\n\n- **Repeats.** Save the time after each message, so running the job again skips the people who already have one.\n- **Late bookings.** Anyone who books after the job runs should get the reminder right away.\n- **Time zones.** Work out “tomorrow” where the tour starts, not where the server is.\n\nKeep the message short: the time, the meeting point, what to bring and a link to cancel.`,
  ],
]

export function getStreamed(index: number) {
  return streamed[index % streamed.length]
}
