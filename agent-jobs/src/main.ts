import { q, t } from "./ctx"
const apps = import.meta.glob("./apps/*.{ts,tsx}")
const app = q.get("app")!
const key = ["./apps/" + app + ".tsx", "./apps/" + app + ".ts"].find((k) => apps[k])!
const m: any = await apps[key]()
await m.mount(document.getElementById("app"))
setTimeout(() => (t.ready = true), 600)
