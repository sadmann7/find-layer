"use client"

import * as React from "react"
import {
  CodeBlock,
  CodeBlockTab,
  CodeBlockTabs,
  CodeBlockTabsList,
  CodeBlockTabsTrigger,
  Pre,
} from "fumadocs-ui/components/codeblock"
import { Terminal } from "lucide-react"

const PackageManagerContext = React.createContext(false)

const commands = {
  npm: "npm install find-layer",
  pnpm: "pnpm add find-layer",
  yarn: "yarn add find-layer",
  bun: "bun add find-layer",
}

export function InstallCommand() {
  return (
    <PackageManagerTabs defaultValue="npm" groupId="package-manager" persist>
      <PackageManagerTabsList>
        {Object.keys(commands).map((name) => (
          <PackageManagerTabsTrigger key={name} value={name}>
            {name}
          </PackageManagerTabsTrigger>
        ))}
      </PackageManagerTabsList>
      {Object.entries(commands).map(([name, command]) => (
        <CodeBlockTab key={name} value={name}>
          <CodeBlock>
            <Pre>
              <code className="px-4" translate="no">
                {command}
              </code>
            </Pre>
          </CodeBlock>
        </CodeBlockTab>
      ))}
    </PackageManagerTabs>
  )
}

export function PackageManagerTabs(
  props: React.ComponentProps<typeof CodeBlockTabs>,
) {
  const isInstall = props.groupId === "package-manager"
  return (
    <PackageManagerContext value={isInstall}>
      <CodeBlockTabs
        className={
          isInstall
            ? "not-prose overflow-hidden [&_figure_button]:after:absolute [&_figure_button]:after:-inset-2.5 [&_figure]:m-0 [&_figure]:rounded-none [&_figure]:border-0 [&_figure]:border-t [&_figure]:bg-fd-card [&_pre]:w-full [&_pre]:whitespace-pre-wrap [&_pre]:wrap-anywhere"
            : undefined
        }
        {...props}
      />
    </PackageManagerContext>
  )
}

export function PackageManagerTabsList(
  props: React.ComponentProps<typeof CodeBlockTabsList>,
) {
  if (!React.use(PackageManagerContext)) return <CodeBlockTabsList {...props} />
  return (
    <div className="flex items-center gap-2 bg-fd-background px-3">
      <Terminal
        className="size-4 shrink-0 text-fd-muted-foreground"
        aria-hidden
      />
      <CodeBlockTabsList
        aria-label="Package manager"
        className="px-0"
        {...props}
      />
    </div>
  )
}

export function PackageManagerTabsTrigger(
  props: React.ComponentProps<typeof CodeBlockTabsTrigger>,
) {
  if (!React.use(PackageManagerContext))
    return <CodeBlockTabsTrigger {...props} />
  return (
    <CodeBlockTabsTrigger
      className="h-10 px-2.5 text-[13px] focus-visible:outline-offset-[-3px] pointer-coarse:h-11"
      {...props}
    />
  )
}
