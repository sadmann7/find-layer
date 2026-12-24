// ffax.mjs <app>...: Firefox's own accessibility tree of the grid, without find-layer and with appText, compared.
import net from "node:net"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawn } from "node:child_process"; import { firefox } from "playwright"; import { serve } from "./lib.mjs"
const sv = await serve(); const port = 30000 + (process.pid % 20000); const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ffax-"))
fs.writeFileSync(path.join(dir, "user.js"), `user_pref("marionette.port",${port});user_pref("accessibility.force_disabled",-1);`)
const ff = spawn(firefox.executablePath(), ["--headless", "--marionette", "--remote-allow-system-access", "--no-remote", "-profile", dir], { stdio: "ignore", env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" } })
let sock; for (let i = 0; i < 100 && !sock; i++) sock = await new Promise((r) => { const s = net.connect(port, "127.0.0.1", () => r(s)); s.on("error", () => setTimeout(() => r(), 200)) })
let buf = Buffer.alloc(0); const waiting = new Map(); let id = 0
sock.on("data", (d) => { buf = Buffer.concat([buf, d]); for (;;) { const c = buf.indexOf(":"); if (c < 0) return; const n = +buf.subarray(0, c); if (buf.length < c + 1 + n) return; const m = JSON.parse(buf.subarray(c + 1, c + 1 + n)); buf = buf.subarray(c + 1 + n); if (Array.isArray(m)) { const w = waiting.get(m[1]); m[2] ? w[1](new Error(JSON.stringify(m[2]).slice(0, 400))) : w[0](m[3]) } } })
const send = (name, params = {}) => new Promise((a, b) => { const s = Buffer.from(JSON.stringify([0, ++id, name, params])); waiting.set(id, [a, b]); sock.write(s.length + ":"); sock.write(s) })
await send("WebDriver:NewSession", {})
const tree = async (app, mode) => {
  await send("Marionette:SetContext", { value: "content" }); await send("WebDriver:Navigate", { url: `${sv.base}?app=${app}&mode=${mode}` }); await new Promise((r) => setTimeout(r, 1500))
  await send("Marionette:SetContext", { value: "chrome" })
  const { value } = await send("WebDriver:ExecuteAsyncScript", { args: [], script: `const done=arguments[arguments.length-1];(async()=>{const A=Cc["@mozilla.org/accessibilityService;1"].getService(Ci.nsIAccessibilityService);const win=Services.wm.getMostRecentWindow("navigator:browser");let doc;for(let i=0;i<40;i++){doc=A.getAccessibleFor(win.gBrowser.selectedBrowser)?.firstChild;if(doc&&doc.childCount)break;await new Promise(r=>win.setTimeout(r,100))}await new Promise(r=>win.setTimeout(r,1200));const out=[];const walk=(a,d)=>{let name="";try{name=a.name||""}catch{}out.push(A.getStringRole(a.role)+" | "+name.trim());for(let c=a.firstChild;c;c=c.nextSibling)walk(c,d+1)};walk(doc,0);return out})().then(done,e=>done(["ERR "+e]))` })
  return value }
const fine = (t) => t.filter((l) => !/^(text container|section) \| ?$/.test(l) && l !== "text leaf | ")
await tree(process.argv[2], "bare"); const same = (l) => l?.replace(/^statictext/, "text leaf")
for (const app of process.argv.slice(2)) { const [a, b] = [fine(await tree(app, "bare")), fine(await tree(app, "app"))]; const diff = []; for (let i = 0; i < Math.max(a.length, b.length) && diff.length < 6; i++) if (same(a[i]) !== same(b[i])) diff.push([a[i], b[i]]); console.log(app, a.length, b.length, diff.length ? "DIFF " + JSON.stringify(diff) : "same"); }
ff.kill(); fs.rmSync(dir, { recursive: true, force: true }); process.exit()
