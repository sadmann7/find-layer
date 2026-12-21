// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node test/find/home-chat-latest.ts <chromium|firefox> [url] [open|closed]
//
// Checks "Latest" on the docs home page chat: one click soon after the
// browser's find bar lands on an old message goes to the end, and stays there
// while a reply streams.
import { launch, sleep, x } from "../../bench/lib.ts"

const [name = "chromium", url = "http://localhost:3000", find = "open"] =
  process.argv.slice(2)
const DELAYS = [0, 50, 100, 150, 200, 300, 500, 800]
const END_THRESHOLD = 40

const { browser, page, version } = await launch(name)

// Waits inside the page, because a slower click can miss the bug.
function clickLatest(delay: number) {
  return page.evaluate(async (delay) => {
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
    const getButton = (text: string) =>
      Array.from(document.querySelectorAll("button")).find((button) =>
        button.textContent!.includes(text),
      )
    const feed = document.querySelector('[role="feed"]')!
    const status = feed.closest("section")!.querySelector('[role="status"]')!
    const giveUpAt = performance.now() + 4000
    while (!status.textContent) {
      if (performance.now() > giveUpAt) return "Find did not jump"
      await wait(5)
    }
    await wait(delay)
    if (!getButton("Stop")) return "the reply had ended"
    const { scrollHeight } = feed
    getButton("Latest")!.click()
    await wait(150)
    let farthest = 0
    for (let i = 0; i < 30; i++) {
      await wait(50)
      const left = feed.scrollHeight - feed.scrollTop - feed.clientHeight
      farthest = Math.max(farthest, Math.round(left))
    }
    if (feed.scrollHeight === scrollHeight) return "the reply did not grow"
    return farthest
  }, delay)
}

let failures = 0
for (const delay of DELAYS) {
  await page.goto(url)
  await page.getByRole("feed").getByRole("article").first().waitFor()
  await sleep(1000)
  await page.getByRole("button", { name: "Stream a sample reply" }).click()
  const clicked = clickLatest(delay)
  x("key:ctrl+f", "sleep:100", "key:ctrl+a", "type:blue heron")
  if (find === "closed") x("key:Escape")
  const result = await clicked
  const isPass = typeof result === "number" && result <= END_THRESHOLD
  if (!isPass) failures++
  console.log(
    isPass ? "PASS" : "FAIL",
    `Latest ${delay} ms after the jump:`,
    typeof result === "number" ? `at most ${result}px from the end` : result,
  )
}

console.log(`${name} ${version}, Find ${find}: ${failures} failed`)
await browser.close()
process.exit(failures ? 1 : 0)
