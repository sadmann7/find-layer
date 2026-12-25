import { execFileSync } from "node:child_process"
import fs from "node:fs"
import { serve, sleep } from "../harness/lib.mjs"
const out = process.argv[2] + "/android"; fs.mkdirSync(out, { recursive: true })
const adb = (...a) => execFileSync("adb", a, { maxBuffer: 5e7 }).toString()
const sh = (c) => adb("shell", c)
const shot = (n) => fs.writeFileSync(`${out}/${n}.png`, execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 5e7 }))
function ui() { for (let i = 0; i < 4; i++) try { sh("uiautomator dump /sdcard/u.xml"); return adb("exec-out", "cat", "/sdcard/u.xml") } catch {} return "" }
const node = (x, re) => x.split("<node").find((n) => re.test(n))
async function tap(re, tries = 8) { for (let i = 0; i < tries; i++) { const n = node(ui(), re); if (n) { const [, a, b, c, d] = n.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).map(Number); sh(`input tap ${(a + c) >> 1} ${(b + d) >> 1}`); await sleep(900); return true } await sleep(700) } return false }
const sv = await serve(); const port = new URL(sv.base).port; for (let i = 0; ; i++) { try { adb("wait-for-device"); adb("reverse", `tcp:${port}`, `tcp:${port}`); break } catch (e) { if (i > 20) throw e; await sleep(5000) } }
const version = (p) => sh(`dumpsys package ${p} | grep versionName | head -1`).trim()
console.log("android", sh("getprop ro.build.version.release").trim(), "chrome", version("com.android.chrome"), "webview", version("com.google.android.webview"))
async function state(socket, own) {
  try { adb("forward", "tcp:9333", `localabstract:${socket}`); const list = await (await fetch("http://127.0.0.1:9333/json")).json(); const page = list.find((p) => p.url.includes(`:${port}/`)); const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j })
    const js = `(() => { const T = __t; const box = (document.querySelector("[data-root]")).getBoundingClientRect(); const w = document.createTreeWalker(document.querySelector(".fl-layer"), 4), hits = []; const r = document.createRange(); while (w.nextNode()) { const at = w.currentNode.data.toLowerCase().indexOf(new URLSearchParams(location.search).get("q")); if (at < 0) continue; r.setStart(w.currentNode, at); r.setEnd(w.currentNode, at + 4); const c = r.getBoundingClientRect(); if (c.width && c.top < box.bottom && c.bottom > box.top) hits.push([T.layers[0].rowOf(w.currentNode, at), Math.round(c.left), Math.round(c.top)]) } return JSON.stringify({ vw: innerWidth, dpr: devicePixelRatio, reaches: T.layers[0].reachesHiddenRows, hits }) })()`
    ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: own ?? js, awaitPromise: true } })); const m = await new Promise((r) => (ws.onmessage = (e) => r(JSON.parse(e.data)))); ws.close(); return m.result.result.value ?? JSON.stringify(m.result).slice(0, 200) } catch (e) { return "no state: " + e.message }
}
try { sh(`echo "chrome --disable-fre --no-default-browser-check --no-first-run" > /data/local/tmp/chrome-command-line`); sh("am set-debug-app --persistent com.android.chrome") } catch {}
const pages = process.argv[3] ? process.argv[3].split(",").map((a) => [a, "zebrafish"]) : [["tan", "zebrafish"], ["tan", "quokka"], ["tanchat", "zebrafish"], ["rw2", "zebrafish"]]
for (const [app, q] of pages) for (let run = 1; run <= 3; run++) {
  const tag = `chrome-${app}-${q}-${run}`
  try { sh("am force-stop com.android.chrome"); sh(`am start -a android.intent.action.VIEW -d 'http://127.0.0.1:${port}/?app=${app}&mode=layer&phone&q=${q}' com.android.chrome`); await sleep(run === 1 && app === "tan" ? 15000 : 7000)
    if (run === 1) shot(tag + "-open"); await tap(/text="(No thanks|Not now|Got it|Accept &amp; continue|Use without an account|Stay signed out|Skip)"/, 1); await tap(/content-desc="[^"]*(More options|Customize and control)[^"]*"/); if (!(await tap(/text="Find in page[^"]*"/, 2))) { sh("input swipe 700 1500 700 600"); await sleep(600); await tap(/text="Find in page[^"]*"/, 2) }
    if (!node(ui(), /find_query|find_status|find_in_page/)) throw new Error("no find bar"); sh(`input text ${q}`); await sleep(2500)
    for (let i = 0; i < 5; i++) { if (i) { await tap(/content-desc="Find (next|Next)[^"]*"|resource-id="[^"]*find_next[^"]*"/, 2); await sleep(1500) } const status = node(ui(), /find_status/)?.match(/text="([^"]*)"/)?.[1]; shot(`${tag}-${i}`); console.log(JSON.stringify({ tag, i, status, state: await state("chrome_devtools_remote") })) }
  } catch (e) { shot(tag + "-error"); console.log(tag, "ERR", e.message.slice(0, 300)) }
}
for (const app of ["tanchat"]) for (let run = 1; run <= 3; run++) {
  sh("am force-stop test.webview"); sh(`am start -n test.webview/.Main --es q x --es url 'http://127.0.0.1:${port}/?app=${app}&mode=bare&phone'`); await sleep(7000); const pid = sh("pidof test.webview").trim()
  console.log(JSON.stringify({ control: "own scrollToIndex, no find-layer", run, state: await state("webview_devtools_remote_" + pid, `(async () => { const out = []; for (const i of [1300, 2450]) { __t.scrollTo(i); await new Promise((r) => setTimeout(r, 2500)); const b = document.querySelector("[data-root]").getBoundingClientRect(); out.push([i, [...document.querySelectorAll("[data-id]")].filter((e) => { const r = e.getBoundingClientRect(); return r.top < b.bottom && r.bottom > b.top }).map((e) => e.dataset.id)]) } return JSON.stringify(out) })()`) }))
}
for (const [app, q] of pages) for (let run = 1; run <= 3; run++) {
  const tag = `webview-${app}-${q}-${run}`
  try { sh("am force-stop test.webview"); sh("logcat -c"); sh(`am start -n test.webview/.Main --es q ${q} --es url 'http://127.0.0.1:${port}/?app=${app}&mode=layer&phone&q=${q}'`); await sleep(7000); const pid = sh("pidof test.webview").trim()
    for (let i = 0; i < 5; i++) { sh(`input keyevent ${i ? "KEYCODE_F2" : "KEYCODE_F1"}`); await sleep(2200); shot(`${tag}-${i}`); const log = sh("logcat -d -s FINDTEST:I").trim().split("\n"); console.log(JSON.stringify({ tag, i, log: log.filter((l) => /done=true/.test(l)).at(-1)?.replace(/.*FINDTEST: /, "").trim(), state: await state("webview_devtools_remote_" + pid) })) }
  } catch (e) { shot(tag + "-error"); console.log(tag, "ERR", e.message.slice(0, 300)) }
}
const fx = "org.mozilla.firefox"
if (sh(`pm list packages ${fx}`).includes(fx)) { console.log("firefox", version(fx))
  for (const [app, q] of pages) for (let run = 1; run <= 3; run++) { const tag = `firefox-${app}-${q}-${run}`
    try { sh(`am start -a android.intent.action.VIEW -d 'http://127.0.0.1:${port}/?app=${app}&mode=layer&phone&q=${q}&r=${run}' ${fx}`); await sleep(run === 1 ? 15000 : 7000); if (run === 1) shot(tag + "-open")
      await tap(/text="(Not now|Skip|Continue|Agree and continue|Accept|No thanks|Cancel|Don’t allow|Don't allow)"/, 2); await tap(/text="(Not now|Skip|No thanks)"/, 1); await tap(/text="(Not now|Skip|No thanks)"/, 1)
      if (app === "tan" && run === 1 && q === "zebrafish") { shot(tag + "-after"); fs.writeFileSync(`${out}/firefox.xml`, ui()) }
      await tap(/content-desc="(Menu|More options)[^"]*"|resource-id="[^"]*(mozac_browser_toolbar_menu|menu_button)[^"]*"/i, 4); shot(tag + "-menu"); if (!(await tap(/text="Find in page[^"]*"|content-desc="Find in page[^"]*"/, 2))) { sh("input swipe 500 1900 500 900"); await sleep(700); await tap(/text="Find in page[^"]*"|content-desc="Find in page[^"]*"/, 2) }
      const x = ui(); if (!/find_in_page|Find in page/.test(x)) throw new Error("no find bar"); sh(`input text ${q}`); await sleep(3000)
      for (let i = 0; i < 5; i++) { if (i) { await tap(/content-desc="Find next[^"]*"|resource-id="[^"]*next_btn[^"]*"/i, 2); await sleep(1500) } const status = ui().match(/text="(\d+ ?(?:\/|of) ?\d+)"/)?.[1]; shot(`${tag}-${i}`); console.log(JSON.stringify({ tag, i, status })) }
      sh("input keyevent KEYCODE_BACK"); await sleep(500)
    } catch (e) { shot(tag + "-error"); console.log(tag, "ERR", e.message.slice(0, 300)) } } }
process.exit()
