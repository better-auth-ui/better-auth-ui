import { resolve } from "node:path"
import react from "@vitejs/plugin-react"
import { playwright } from "@vitest/browser-playwright"
import { defineConfig } from "vitest/config"
import { authCommands } from "../../tools/testing/real-auth/backend"

export default defineConfig({
  plugins: [react()],
  resolve: {
    dedupe: ["react", "react-dom"],
    alias: {
      "@better-auth-ui/core": resolve(import.meta.dirname, "../core/src"),
      "@better-auth-ui/react": resolve(import.meta.dirname, "../react/src")
    }
  },
  test: {
    globals: true,
    browser: {
      commands: authCommands,
      enabled: true,
      headless: true,
      // Keep failure screenshots out of `__screenshots__/`, which is reserved
      // for tracked `toMatchScreenshot()` reference images.
      screenshotDirectory: ".vitest-attachments/screenshots",
      provider: playwright(),
      instances: [{ browser: "chromium" }]
    },
    include: ["tests/**/*.test.{ts,tsx}"]
  }
})
