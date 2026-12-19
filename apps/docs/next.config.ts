import { createMDX } from "fumadocs-mdx/next"

const withMDX = createMDX({ outDir: "src/.source" })

export default withMDX({
  devIndicators: false,
  agentRules: false,
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/llms.txt", destination: "/llms/llms.txt" },
        { source: "/llms-full.txt", destination: "/llms/llms-full.txt" },
        { source: "/:path*.md", destination: "/llms/:path*.md" },
      ],
    }
  },
})
