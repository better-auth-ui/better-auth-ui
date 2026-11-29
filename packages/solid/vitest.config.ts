import { resolve } from "node:path"
import solid from "vite-plugin-solid"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [solid({ ssr: true })],
  resolve: {
    alias: {
      "@better-auth-ui/core": resolve(import.meta.dirname, "../core/src")
    }
  },
  test: {
    globals: true,
    environment: "node",
    include: ["tests/**/*.test.{ts,tsx}"],
    setupFiles: ["./tests/jest-dom-stub.ts"]
  }
})
