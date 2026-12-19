import { chromium, firefox, webkit } from "playwright"

const all = { chromium, firefox, webkit }

export const engines = (process.env.BROWSERS || "chromium,firefox")
  .split(",")
  .map((name) => {
    if (!(name in all)) throw new Error("Unknown browser: " + name)
    return [name, all[name as keyof typeof all]] as const
  })

export const knownIssue = (name: string, engine: string, reason: string) =>
  name === engine ? { todo: reason } : {}
