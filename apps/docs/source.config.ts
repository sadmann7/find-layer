import type { remarkNpm } from "fumadocs-core/mdx-plugins"
import { defineConfig, defineDocs } from "fumadocs-mdx/config"

export const { docs, meta } = defineDocs({
  dir: "./content/docs",
  docs: {
    postprocess: {
      includeProcessedMarkdown: { output: "function", headingIds: false },
    },
  },
})

const packageManager = "package-manager"

// Keep the original pnpm commands in the Markdown shipped with the package.
function remarkInstallBlocks(): ReturnType<typeof remarkNpm> {
  return (tree) => {
    for (const node of tree.children) {
      if (node.type !== "code" || node.lang !== "sh") continue
      if (!/^pnpm add /m.test(node.value)) continue
      node.lang = "npm"
      node.value = node.value.replace(/^pnpm add /gm, "npm install ")
    }
  }
}

// Give each alternative its own copy button while sharing the package manager tabs.
function remarkInstallAlternatives(): ReturnType<typeof remarkNpm> {
  return (tree) => {
    for (const group of tree.children) {
      if (
        group.type !== "mdxJsxFlowElement" ||
        group.name !== "CodeBlockTabs" ||
        !group.attributes.some(
          (attr) =>
            attr.type === "mdxJsxAttribute" &&
            attr.name === "groupId" &&
            attr.value === packageManager,
        )
      )
        continue
      for (const tab of group.children) {
        if (tab.type !== "mdxJsxFlowElement" || tab.name !== "CodeBlockTab")
          continue
        const [block] = tab.children
        if (block?.type !== "code") continue
        const commands = block.value
          .split(/^# (?:or|Solid [12])\n/m)
          .filter(Boolean)
        if (commands.length !== 2) continue
        const labels = block.value.startsWith("# Solid")
          ? ["Solid 1", "Solid 2"]
          : ["TanStack Virtual", "virtua"]
        tab.children = commands.map((command, index) => ({
          ...block,
          value: command.trim(),
          meta: `title="${labels[index]}"`,
        }))
      }
    }
  }
}

export default defineConfig({
  mdxOptions: {
    remarkPlugins: (plugins) => [
      remarkInstallBlocks,
      ...plugins,
      remarkInstallAlternatives,
    ],
    remarkNpmOptions: { persist: { id: packageManager } },
  },
})
