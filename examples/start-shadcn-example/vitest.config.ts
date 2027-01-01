import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { playwright } from "@vitest/browser-playwright"
import { defineConfig } from "vitest/config"
import { authCommands } from "../../tools/testing/real-auth/backend"
import { reactCompiler } from "../../tools/testing/react-compiler"

export default defineConfig({
  plugins: [tailwindcss(), react()],
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "src"),
      "@better-auth-ui/core": resolve(
        import.meta.dirname,
        "../../packages/core/src"
      ),
      "@better-auth-ui/react": resolve(
        import.meta.dirname,
        "../../packages/react/src"
      )
    }
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          environment: "node",
          include: ["tests/source-sync.test.ts"],
          name: "source-sync"
        }
      },
      {
        extends: true,
        test: {
          browser: {
            commands: authCommands,
            enabled: true,
            headless: true,
            instances: [{ browser: "chromium" }],
            provider: playwright(),
            screenshotDirectory: ".vitest-attachments/screenshots"
          },
          include: ["tests/**/*.browser.test.{ts,tsx}"],
          name: "browser"
        }
      },
      {
        extends: true,
        plugins: [reactCompiler()],
        test: {
          browser: {
            enabled: true,
            headless: true,
            instances: [{ browser: "chromium" }],
            provider: playwright(),
            screenshotDirectory: ".vitest-attachments/screenshots"
          },
          globals: true,
          include: ["tests/**/*.react-compiler.test.tsx"],
          name: "react-compiler"
        }
      }
    ]
  }
})
