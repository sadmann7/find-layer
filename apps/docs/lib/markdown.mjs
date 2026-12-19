import { asMarkdown } from "fumadocs-core/server"
import { installPrompts } from "./install-prompts.mjs"

function InstallPrompt() {
  if (asMarkdown()) return `\`\`\`text\n${installPrompts[0].text}\n\`\`\``
}

export async function renderPage({ data }) {
  const body = await data.getText("processed", {
    components: { InstallPrompt },
  })
  return (
    [`# ${data.title}`, data.description, body].filter(Boolean).join("\n\n") +
    "\n"
  )
}
