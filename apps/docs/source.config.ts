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

export default defineConfig({
  mdxOptions: {
    remarkPlugins: (plugins) => [remarkInstallBlocks, ...plugins],
    remarkNpmOptions: { persist: { id: "package-manager" } },
  },
})
