// Records Tab order, focus and reading order for each variant of the chat.
// Pass the browser, one of keys, tree, mount or mouse, and a JSON file to write.
import fs from "node:fs"
import path from "node:path"
import { chromium, firefox, type Page } from "playwright"
import { serve } from "../../../bench/lib.ts"
import { openFirefoxTree, type Tree } from "./firefox-tree.ts"

const root = path.resolve(import.meta.dirname, "../../..")
const [name, mode, out] = process.argv.slice(2)
const isChromium = name === "chromium"
const { server, base } = await serve(root)
const url = (query: string) => `${base}test/page/tab-order/index.html?${query}`
const variants = process.env.VARIANTS?.split(",") ?? [
  "bare",
  "owns",
  "manage",
  "flow",
  "rowlinks",
  "rowlinks-owned",
  "rowlinks-live",
]
const results: Record<string, any> = { browser: name }

const settle = `await new Promise((r) => setTimeout(r, 250));`
const states: Record<string, [string, string]> = {
  "mid chat": ["", `__tab.scrollTo(12); ${settle}`],
  "after a long jump": [
    "",
    `__tab.scrollTo(4); ${settle} __tab.scrollTo(22); ${settle}`,
  ],
  "reply streamed": [
    "",
    `__tab.scrollTo(29); ${settle} __tab.stream('<p>New text with <a href="#x">link 29a</a> and more.</p><p>Second part.</p>'); ${settle}`,
  ],
  "text hidden, row drawn": ["&overscan=0", `__tab.scrollTo(12); ${settle}`],
  "text kept, row gone": [
    "",
    `__tab.layer.select(2, 0, 0, 4); ${settle} __tab.scrollTo(22); ${settle}`,
  ],
}

/** One line for each thing read, in tree order. */
function flatten(tree: Tree): string[] {
  const lines: string[] = []
  const visit = ({ role, name, children }: Tree) => {
    const isLeaf =
      /^(link|push button|button|StaticText|text leaf|statictext)$/.test(role)
    if (role === "article") lines.push(`[${name}]`)
    if (isLeaf && name.trim()) {
      const kind = /button/.test(role)
        ? "button "
        : role === "link"
          ? "link "
          : ""
      lines.push(kind + `"${name.trim().slice(0, 34)}"`)
      return
    }
    children.forEach(visit)
    if (role === "article") lines.push("[end]")
  }
  visit(tree)
  return lines
}

async function chromiumTree(page: Page): Promise<Tree> {
  const cdp = await page.context().newCDPSession(page)
  const { nodes } = await cdp.send("Accessibility.getFullAXTree")
  const all = new Map(nodes.map((node) => [node.nodeId, node]))
  const read = (id: string): Tree => {
    const node = all.get(id)!
    return {
      role: node.ignored ? "ignored" : String(node.role?.value),
      name: node.ignored ? "" : String(node.name?.value ?? ""),
      children: (node.childIds ?? []).filter((id) => all.has(id)).map(read),
    }
  }
  await cdp.detach()
  return read(nodes[0].nodeId)
}

async function trees() {
  const cases = variants.flatMap((v) =>
    Object.keys(states).map((s) => [v, s] as const),
  )
  if (isChromium) {
    const browser = await chromium.launch()
    const page = await browser.newPage({
      viewport: { width: 900, height: 620 },
    })
    for (const [v, s] of cases) {
      const [query, script] = states[s]
      await page.goto(url(`v=${v}${query}`))
      await page.waitForSelector("html[data-ready]")
      await page.evaluate(`(async () => { ${script} })()`)
      ;(results[v] ??= {})[s] = flatten(await chromiumTree(page))
    }
    await browser.close()
  } else {
    const gecko = await openFirefoxTree()
    // Gecko fills the first tree in after it answers.
    await gecko.goto(url("v=bare"))
    await gecko.tree()
    for (const [v, s] of cases) {
      const [query, script] = states[s]
      await gecko.goto(url(`v=${v}${query}`))
      await gecko.run(
        `while (!document.documentElement.hasAttribute("data-ready")) await new Promise((r) => setTimeout(r, 20)); ${script}`,
      )
      ;(results[v] ??= {})[s] = flatten(await gecko.tree())
    }
    await gecko.close()
  }
}

const reader = fs.readFileSync(
  path.join(
    root,
    "node_modules/@guidepup/virtual-screen-reader/lib/esm/index.browser.js",
  ),
  "utf8",
)

const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement
    if (el === document.body) return "(page)"
    const label = el.getAttribute("aria-label") ?? el.textContent!.trim()
    if (el.id === "scroller") return "(scroll area)"
    if (el.matches("pre")) return `code ${el.closest(".fl-row")?.id.slice(5)}`
    return label.slice(0, 30)
  })

async function walk(page: Page, key: string, end: string, limit = 170) {
  const stops: string[] = [await focused(page)]
  while (stops.length < limit) {
    await page.keyboard.press(key)
    // The list draws the next rows after the scroll that focus causes.
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => setTimeout(r))),
    )
    stops.push(await focused(page))
    if (stops.at(-1) === end) break
  }
  return stops
}

// Which comes first in the page, the layer or the rows, and what follows from it.
async function mount() {
  const browser = await (isChromium ? chromium : firefox).launch()
  const page = await browser.newPage({ viewport: { width: 900, height: 620 } })
  const open = async (query: string, file = "tab-order/index") => {
    await page.goto("about:blank")
    await page.goto(`${base}test/page/${file}.html?${query}`)
    await page.waitForSelector("html[data-ready]")
  }
  const order = () =>
    page.evaluate(() =>
      Array.from(
        document.querySelector(".fl-layer")!.parentElement!.children,
        (el) => el.getAttribute("data-index") ?? "LAYER",
      ).join(" "),
    )
  const scroll = async (selector: string, top: number) => {
    await page.evaluate(
      ([selector, top]) =>
        (document.querySelector(selector as string)!.scrollTop = top as number),
      [selector, top],
    )
    await page.waitForTimeout(250)
  }
  for (const [what, query, file, scroller] of [
    ["rows drawn after mount", "v=owns", "tab-order/index", "#scroller"],
    [
      "rows in the first render",
      "v=owns&rect=1",
      "tab-order/index",
      "#scroller",
    ],
    ["the test page's chat", "n=200", "chat", ".chat"],
  ]) {
    await open(query, file)
    const at = [await order()]
    for (const top of [300, 1500, 700]) {
      await scroll(scroller, top)
      at.push(await order())
    }
    results[what] = at
  }
  for (const v of variants) {
    const r: Record<string, any> = (results[v] = {})
    if (v !== "owns") {
      await open(`v=${v}&rect=1`)
      await page.getByText("Before").focus()
      r.forward = await walk(page, "Tab", "After", 110)
      await page.getByText("After").focus()
      r.backward = await walk(page, "Shift+Tab", "Before", 110)
      await open(`v=${v}&rect=1&trap=1&n=4`)
      await page.getByText("Before").focus()
      r.trap = await walk(page, "Tab", "Before", 40)
    }
    for (const rect of ["", "&rect=1"]) {
      await open(`v=${v}&n=4${rect}`)
      r[`spoken${rect}`] = await page.evaluate(async (reader) => {
        // The reader doesn't know that until-found hides text from the tree.
        for (const el of document.querySelectorAll(".fl-layer [hidden]"))
          el.setAttribute("aria-hidden", "true")
        const { virtual } = await import(
          URL.createObjectURL(new Blob([reader], { type: "text/javascript" }))
        )
        await virtual.start({ container: document.querySelector("#scroller") })
        for (let k = 0; k < 55; k++) await virtual.next()
        const log = await virtual.spokenPhraseLog()
        await virtual.stop()
        return log
      }, reader)
    }
    // Counts what the browser's own search finds, without its find bar.
    await open(`v=${v}&n=4`)
    r.found = await page.evaluate(() => {
      getSelection()!.removeAllRanges()
      let count = 0
      const find = (window as any).find
      while (count < 9 && find("link 1a", false, false, false)) count++
      return count
    })
    await page.evaluate(() => (document.activeElement as HTMLElement)?.blur())
    await page.getByText("Before").focus()
    await page.keyboard.press("Tab")
    for (let k = 0; k < 12; k++) {
      if ((await focused(page)).startsWith("link 1a")) break
      await page.keyboard.press("Tab")
    }
    await page.screenshot({
      path: out.replace(/\.json$/, `-${v}.png`),
      clip: { x: 0, y: 30, width: 650, height: 440 },
    })
  }
  await browser.close()
}

// Clicks, drags and Finds across a link with the real mouse.
async function mouse() {
  const browser = await (isChromium ? chromium : firefox).launch()
  const page = await browser.newPage({ viewport: { width: 900, height: 620 } })
  for (const v of variants) {
    const r: Record<string, any> = (results[v] = {})
    await page.goto("about:blank")
    await page.goto(url(`v=${v}&n=6`))
    await page.waitForSelector("html[data-ready]")
    const boxOf = (text: string) =>
      page.evaluate((text) => {
        const walker = document.createTreeWalker(
          document.querySelector(".fl-layer")!,
          4,
        )
        for (let node; (node = walker.nextNode() as Text);) {
          const at = node.data.indexOf(text)
          if (at < 0) continue
          const range = document.createRange()
          range.setStart(node, at)
          range.setEnd(node, at + text.length)
          const { x, y, width, height } = range.getBoundingClientRect()
          return { x, y: y + height / 2, end: x + width }
        }
        throw new Error(`No ${text}`)
      }, text)
    const link = await boxOf("link 1a")
    await page.mouse.click(link.x + 15, link.y)
    r.clicked = [await page.evaluate(() => location.hash), await focused(page)]
    r.focusHidden = await page.evaluate(
      () => !!document.activeElement!.closest("[aria-hidden]"),
    )
    await page.keyboard.press("Tab")
    r.tabAfterClick = await focused(page)
    // The Tab above can scroll the chat.
    await page.goto("about:blank")
    await page.goto(url(`v=${v}&n=6`))
    await page.waitForSelector("html[data-ready]")
    const from = await boxOf("starts here")
    const to = await boxOf("Message 2")
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    const onto = await boxOf("link 1a")
    await page.mouse.move(onto.x + 15, onto.y, { steps: 6 })
    r.dragOntoLink = await page.evaluate(() => getSelection()!.toString())
    await page.mouse.move(to.end, to.y, { steps: 10 })
    await page.mouse.up()
    r.dragAcross = await page.evaluate(() => getSelection()!.toString())
    r.phrase = await page.evaluate(() => {
      getSelection()!.removeAllRanges()
      return (window as any).find(
        "points to link 1a, then",
        false,
        false,
        false,
      )
    })
  }
  await browser.close()
}

async function keys() {
  const browser = await (isChromium ? chromium : firefox).launch()
  const page = await browser.newPage({ viewport: { width: 900, height: 620 } })
  const open = async (query: string) => {
    await page.goto("about:blank")
    await page.goto(url(query))
    await page.waitForSelector("html[data-ready]")
  }
  const pause = () => page.waitForTimeout(250)
  const scrollTo = async (i: number) => {
    await page.evaluate((i) => window.__tab.scrollTo(i), i)
    await pause()
  }
  for (const v of variants) {
    const r: Record<string, any> = (results[v] = {})
    await open(`v=${v}`)
    await page.getByText("Before").focus()
    r.forward = await walk(page, "Tab", "After")
    await open(`v=${v}`)
    await scrollTo(29)
    await page.getByText("After").focus()
    r.backward = await walk(page, "Shift+Tab", "Before")
    await open(`v=${v}&n=1000`)
    await page.getByText("Before").focus()
    const long = await walk(page, "Tab", "After", 120)
    r.long = {
      stops: long.length - 1,
      links: long.filter((s) => s.startsWith("link")).length,
      last: long.at(-1),
    }

    r.focus = {}
    const target = v.startsWith("rowlinks") ? ".row-link" : ".fl-row a"
    const linkOf = (text: string) =>
      page.locator(`${target}:visible`).filter({ hasText: text }).first()
    for (const [what, get] of [
      ["link", () => linkOf("link 12a")],
      ["button", () => page.getByText("Copy 12", { exact: true })],
    ] as const) {
      await open(`v=${v}`)
      await scrollTo(11)
      await get().focus()
      const before = await focused(page)
      await page.evaluate(
        () => (document.querySelector("#scroller")!.scrollTop = 0),
      )
      await pause()
      const after = await focused(page)
      await page.keyboard.press("Tab")
      await pause()
      r.focus[`${what} scrolled away`] = [before, after, await focused(page)]
    }
    for (const [what, html] of [
      [
        "text added after the link",
        '<p>Message 29 has <a href="#s">link 29a</a> and grows',
      ],
      [
        "link moves into bold",
        '<p>Message 29 has <strong><a href="#s">link 29a</a></strong> and grows',
      ],
    ]) {
      await open(`v=${v}`)
      await page.evaluate(() =>
        window.__tab.stream('<p>Message 29 has <a href="#s">link 29a</a></p>'),
      )
      await scrollTo(29)
      await linkOf("link 29a").focus()
      const before = await focused(page)
      for (let k = 1; k < 5; k++)
        await page.evaluate(
          (html) => window.__tab.stream(html),
          `${html}${" word".repeat(k)}.</p>`,
        )
      await pause()
      const after = await focused(page)
      await page.keyboard.press("Tab")
      r.focus[what] = [before, after, await focused(page)]
    }
    await open(`v=${v}&trap=1&n=6`)
    await page.getByText("Before").focus()
    r.trap = await walk(page, "Tab", "Before", 40)

    // Clicks plain text in a message, then presses Tab.
    await open(`v=${v}`)
    await scrollTo(11)
    const row = page.locator("#text-12 p").first()
    await row.click({ position: { x: 20, y: 8 } })
    await page.keyboard.press("Tab")
    r.afterClick = await focused(page)

    await open(`v=${v}`)
    await scrollTo(12)
    if (out)
      await page.screenshot({ path: out.replace(/\.json$/, `-${v}.png`) })
  }
  await browser.close()
}

const start = Date.now()
await { tree: trees, mount, mouse, keys }[mode]!()
server.close()
fs.writeFileSync(out, JSON.stringify(results, null, 1))
console.log(`${name} ${mode} in ${Math.round((Date.now() - start) / 1000)} s`)
process.exit(0)
