// Opens one everyday case and runs a script file in the page, printing what it returns.
//
// Usage: DISPLAY=:93 node bench/everyday/diag.ts <browser:build:app:rows:fl:cpu> <script.js>
// The script is the body of an async function.
import { chromium, firefox } from "playwright"
import fs from "node:fs"
import path from "node:path"
import { serve } from "../lib.ts"

const [spec, file] = process.argv.slice(2)
const [browserName, build, app, rows, fl, cpu = "1"] = spec.split(":")
const { server, base } = await serve(
  path.join(import.meta.dirname, "../tmp/everyday"),
)
const browser = await (browserName === "firefox" ? firefox : chromium).launch({
  headless: false,
  firefoxUserPrefs: { "privacy.reduceTimerPrecision": false },
})
const page = await browser.newPage({ viewport: null })
if (browserName !== "firefox" && Number(cpu) > 1) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(cpu) })
}
page.on("console", (message) => console.log("page:", message.text()))
await page.goto(`${base}${build}/index.html?app=${app}&n=${rows}&fl=${fl}`)
await page.waitForSelector('html[data-ready="1"]')
await page.waitForTimeout(1000)
const result = await page.evaluate(
  `(async () => {${fs.readFileSync(file, "utf8")}})()`,
)
console.log(JSON.stringify(result, null, 1))
await browser.close()
server.close()
