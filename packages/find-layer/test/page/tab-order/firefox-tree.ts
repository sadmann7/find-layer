// Reads Gecko's own accessibility tree through Marionette's privileged context,
// since Playwright can't.
import { spawn } from "node:child_process"
import fs from "node:fs"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import { firefox } from "playwright"

const walk = `
  const [resolve] = [arguments[arguments.length - 1]]
  const service = Cc["@mozilla.org/accessibilityService;1"].getService(Ci.nsIAccessibilityService)
  const get = (f) => { try { return f() } catch { return undefined } }
  const read = (acc) => {
    const children = []
    for (let i = 0; i < acc.childCount; i++) { const c = get(() => acc.getChildAt(i)); if (c) children.push(read(c)) }
    return { role: service.getStringRole(acc.role), name: get(() => acc.name) ?? "", children }
  }
  let tries = 0
  const poll = () => {
    const browser = Services.wm.getMostRecentWindow("navigator:browser").gBrowser.selectedBrowser
    const outer = service.getAccessibleFor(browser)
    const doc = outer && get(() => outer.firstChild)
    if (doc && doc.childCount) return resolve(read(doc))
    if (++tries > 50) return resolve({ role: "none", name: "", children: [] })
    setTimeout(poll, 100)
  }
  setTimeout(poll, 300)
`

export interface Tree {
  role: string
  name: string
  children: Tree[]
}

export async function openFirefoxTree() {
  const port = 20000 + (process.pid % 20000)
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "tab-order-"))
  fs.writeFileSync(
    path.join(profile, "user.js"),
    `user_pref("marionette.port", ${port});\nuser_pref("accessibility.force_disabled", -1);\n`,
  )
  const child = spawn(
    firefox.executablePath(),
    [
      "-headless",
      "-no-remote",
      "-profile",
      profile,
      "-marionette",
      "-remote-allow-system-access",
    ],
    {
      stdio: "ignore",
      env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
    },
  )
  let socket: net.Socket | undefined
  for (let k = 0; k < 100 && !socket; k++) {
    socket = await new Promise((resolve) => {
      const s = net.connect(port, "127.0.0.1")
      s.once("connect", () => resolve(s))
      s.once("error", () => setTimeout(resolve, 150))
    })
  }
  if (!socket) throw new Error("Marionette didn't start")
  let buffer = Buffer.alloc(0)
  let id = 0
  const waiting = new Map<number, [(v: any) => void, (e: Error) => void]>()
  socket.on("data", (data) => {
    buffer = Buffer.concat([buffer, data])
    for (;;) {
      const colon = buffer.indexOf(":")
      if (colon < 0) return
      const end = colon + 1 + Number(buffer.subarray(0, colon))
      if (buffer.length < end) return
      const message = JSON.parse(buffer.subarray(colon + 1, end).toString())
      buffer = buffer.subarray(end)
      if (!Array.isArray(message)) continue
      const [, key, error, result] = message
      const [resolve, reject] = waiting.get(key)!
      if (error) reject(new Error(JSON.stringify(error)))
      else resolve(result)
    }
  })
  function send(name: string, params: object = {}): Promise<any> {
    const key = ++id
    const body = JSON.stringify([0, key, name, params])
    socket!.write(`${Buffer.byteLength(body)}:${body}`)
    return new Promise((resolve, reject) => waiting.set(key, [resolve, reject]))
  }
  await send("WebDriver:NewSession", {})
  return {
    goto: (url: string) => send("WebDriver:Navigate", { url }),
    run: async (script: string) =>
      (
        await send("WebDriver:ExecuteAsyncScript", {
          script: `const done = arguments[arguments.length - 1]; (async () => { ${script} })().then(done)`,
          args: [],
        })
      ).value,
    async tree(): Promise<Tree> {
      await send("Marionette:SetContext", { value: "chrome" })
      const { value } = await send("WebDriver:ExecuteAsyncScript", {
        script: walk,
        args: [],
      })
      await send("Marionette:SetContext", { value: "content" })
      return value
    },
    async close() {
      socket!.destroy()
      const gone = new Promise((resolve) => child.once("exit", resolve))
      child.kill()
      await gone
      fs.rmSync(profile, { recursive: true, force: true })
    },
  }
}
