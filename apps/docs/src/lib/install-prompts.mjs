const frameworks = [
  {
    name: "Plain JS",
    project: "plain JavaScript project. No framework is required",
    adapter:
      "Use find-layer/tanstack-virtual for TanStack Virtual, find-layer/virtua for virtua, find-layer/react-window for react-window 2, or find-layer for a custom list.",
  },
  {
    name: "React",
    project: "React project. It needs React 18 or newer",
    adapter:
      "Use find-layer/react with useTanstackTextLayer for TanStack Virtual, useVirtuaTextLayer for virtua, useReactWindowTextLayer for react-window 2, or useTextLayer for a custom list.",
  },
  {
    name: "Vue",
    project: "Vue project. It needs Vue 3.5 or later in the 3.x series",
    adapter: frameworkAdapter("vue"),
  },
  {
    name: "Svelte",
    project: "Svelte project. It needs Svelte 5.61 or later in the 5.x series",
    adapter: frameworkAdapter("svelte"),
  },
  {
    name: "Solid",
    project:
      "Solid project. Use Solid 1.9 or later in 1.x for TanStack Virtual, or Solid 2.x with @solidjs/web for virtua",
    adapter: frameworkAdapter("solid"),
  },
  {
    name: "Angular",
    project: "Angular project. It needs Angular 22.x",
    adapter: frameworkAdapter("angular"),
  },
]

function frameworkAdapter(framework) {
  return `Use find-layer/${framework} for TanStack Virtual, virtua, or a custom list. For a react-window 2 list in React, use find-layer/react-window.`
}

export const installPrompts = frameworks.map(({ name, project, adapter }) => ({
  name,
  text: `Set up find-layer in this ${project}.

1. Install find-layer with the project's package manager. If a policy blocks it, stop and ask me without changing the policy.
2. Add "Before using find-layer, read node_modules/find-layer/docs/llms.txt" to AGENTS.md and read it now.
3. Make the list searchable. ${adapter}
4. Open the page. Press Cmd+F or Ctrl+F and search for text unique to a row far offscreen. Check that the browser's Find bar counts it and scrolls to it.`,
}))
