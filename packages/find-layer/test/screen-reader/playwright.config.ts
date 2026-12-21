import { screenReaderConfig } from "@guidepup/playwright"
import { defineConfig } from "@playwright/test"

export default defineConfig({
  ...screenReaderConfig,
  testDir: ".",
  testMatch: "nvda.spec.ts",
  timeout: 4 * 60_000,
  reporter: "list",
  outputDir: "../../results/nvda",
  use: {
    ...screenReaderConfig.use,
    locale: "en-US",
    viewport: { width: 1000, height: 700 },
  },
  projects: [
    { name: "chrome", use: { browserName: "chromium", channel: "chrome" } },
    { name: "firefox", use: { browserName: "firefox" } },
  ],
})
