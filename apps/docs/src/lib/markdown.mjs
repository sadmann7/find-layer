import { asMarkdown } from "fumadocs-core/server"
import { installPrompts } from "./install-prompts.mjs"

function InstallCommand() {
  return asMarkdown()
    ? "Or install it yourself: `npm install find-layer`"
    : null
}

function InstallPrompt() {
  if (!asMarkdown()) return null
  return installPrompts
    .map(({ name, text }) => `### ${name}\n\n\`\`\`text\n${text}\n\`\`\``)
    .join("\n\n")
}

export async function renderPage({ data }) {
  const body = await data.getText("processed", {
    components: { InstallPrompt, InstallCommand },
  })
  return (
    [`# ${data.title}`, data.description, body].filter(Boolean).join("\n\n") +
    "\n"
  )
}
