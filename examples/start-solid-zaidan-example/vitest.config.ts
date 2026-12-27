import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import { playwright } from "@vitest/browser-playwright"
import solid from "vite-plugin-solid"
import { defineConfig } from "vitest/config"
import { authCommands } from "../../tools/testing/real-auth/backend"

export default defineConfig({
  optimizeDeps: {
    include: ["@tanstack/solid-store"]
  },
  plugins: [tailwindcss(), solid({ ssr: true })],
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "src"),
      "@better-auth-ui/core": resolve(
        import.meta.dirname,
        "../../packages/core/src"
      ),
      "@better-auth-ui/solid": resolve(
        import.meta.dirname,
        "../../packages/solid/src"
      )
    },
    dedupe: ["solid-js", "solid-js/store", "solid-js/web"]
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          environment: "node",
          exclude: ["tests/**/*.browser.test.{ts,tsx}"],
          include: ["tests/**/*.test.{ts,tsx}"],
          name: "unit"
        }
      },
      {
        extends: true,
        // Prebundle the browser build so Playwright does not intercept thousands
        // of icon modules per test file. Server tests need Solid's JSX transform.
        optimizeDeps: { include: ["lucide-solid"] },
        resolve: {
          alias: {
            "lucide-solid": fileURLToPath(import.meta.resolve("lucide-solid"))
          }
        },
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
      }
    ]
  }
})
