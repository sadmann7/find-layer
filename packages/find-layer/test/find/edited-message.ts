// Edits the chat message that holds the find bar's current match, then checks
// that Enter goes to the edited message instead of skipping it.
//
// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node test/find/edited-message.ts <chromium|firefox>.
import path from "node:path"
import { PNG } from "pngjs"
import { launch, serve, sleep, x } from "../../bench/lib.ts"

const [name = "chromium"] = process.argv.slice(2)
const WORD = "kiwifruit"
const EDITED = 20
const edits = {
  "a list and a paragraph become a paragraph": [
    `- one\n- two\n\nsay ${WORD} now`,
    `now ${WORD} alone`,
  ],
  "a heading and a paragraph become a paragraph": [
    `# one\n\nsay ${WORD} now`,
    `now ${WORD} alone`,
  ],
  "a custom element that writes its text gets another text": [
    `<chat-message text="say ${WORD} now"></chat-message>`,
    `<chat-message text="now ${WORD} alone"></chat-message>`,
  ],
}

const { server, base } = await serve(
  path.resolve(import.meta.dirname, "../page"),
)
const { browser, page, version } = await launch(name)

// Firefox selects its match, and Chromium paints it with ::search-text.
async function matchedRow() {
  if (name === "firefox")
    return page.evaluate(() => window.__chat.layer.rowOfSelection())
  const { width, data } = PNG.sync.read(await page.screenshot())
  let at = -1
  for (let i = 0; at < 0 && i < data.length; i += 4)
    if (data[i] > 220 && data[i + 1] < 50 && data[i + 2] > 220) at = i / 4
  return page.evaluate(
    ([left, top]) =>
      window.__chat.layer.rowOf(
        document.elementFromPoint(left, top) ?? document,
      ),
    [at % width, Math.floor(at / width)],
  )
}

let failures = 0
for (const [label, [before, after]] of Object.entries(edits)) {
  await page.goto(`${base}chat.html?n=60`)
  await page.waitForFunction(() => document.documentElement.dataset.ready)
  await page.evaluate(() =>
    customElements.define(
      "chat-message",
      class extends HTMLElement {
        connectedCallback() {
          this.textContent = this.getAttribute("text")
        }
      },
    ),
  )
  await page.evaluate(
    ({ before, word, edited }) =>
      window.__chat.edit((old) =>
        old.map((message, i) => ({
          ...message,
          text:
            i === edited ? before : `message ${i} ${i % 15 === 5 ? word : ""}`,
        })),
      ),
    { before, word: WORD, edited: EDITED },
  )
  await page.bringToFront()
  x("key:ctrl+f", "sleep:300", "key:ctrl+a", `type:${WORD}`)
  await sleep(700)
  let found = await matchedRow()
  for (let i = 0; i < 4 && found !== EDITED; i++) {
    x("key:Return")
    await sleep(500)
    found = await matchedRow()
  }
  await page.evaluate(({ id, after }) => window.__chat.say(id, () => after), {
    id: await page.evaluate((i) => window.__chat.messages[i].id, EDITED),
    after,
  })
  await sleep(300)
  x("key:Return")
  await sleep(700)
  const next = await matchedRow()
  const isPass = found === EDITED && next === EDITED
  if (!isPass) failures++
  console.log(isPass ? "PASS" : "FAIL", label, { found, next })
  x("key:Escape")
}
console.log(`${name} ${version}: ${failures} failed`)
await browser.close()
server.close()
process.exit(failures ? 1 : 0)
