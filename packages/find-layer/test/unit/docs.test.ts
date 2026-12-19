import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import { test } from "node:test"
import { installPrompts } from "../../../../apps/docs/src/lib/install-prompts.mjs"

const docs = new URL("../../docs/", import.meta.url)

test("the installed index links to a Markdown guide for every docs page", () => {
  const content = new URL(
    "../../../../apps/docs/content/docs/",
    import.meta.url,
  )
  const index = readFileSync(new URL("llms.txt", docs), "utf8")
  const pages = readdirSync(content, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".mdx"))
    .map((file) => file.replace(/\.mdx$/, ".md"))
  const links = Array.from(index.matchAll(/\]\(([^)]+\.md)\)/g), (m) => m[1])
  assert.deepEqual(links.toSorted(), pages.toSorted())
  for (const link of links) {
    const page = readFileSync(new URL(link, docs), "utf8")
    assert.match(page, /^# /)
    assert.doesNotMatch(page, /\]\(\/docs|<InstallPrompt/)
  }
})

test("the installed guide includes every prompt and the README includes plain JS", () => {
  const readme = readFileSync(new URL("../README.md", docs), "utf8")
  const guide = readFileSync(new URL("index.md", docs), "utf8")
  for (const { name, text } of installPrompts) {
    assert.ok(guide.includes(text), name)
  }
  assert.ok(readme.includes(installPrompts[0].text))
})
