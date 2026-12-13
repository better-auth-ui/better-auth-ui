import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "vite"

export default defineConfig(async ({ command, mode, isPreview }) => ({
  envDir: false as const,
  server: { host: "127.0.0.1", strictPort: true },
  plugins: [
    tailwindcss(),
    command === "serve" && !isPreview && mode === "inspect"
      ? (await import("@effect/ui-devtools/node")).DevToolsVite.plugin({
          port: 4781,
          dispatch: false
        })
      : null
  ]
}))
