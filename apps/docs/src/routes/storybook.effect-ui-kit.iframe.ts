import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { createFileRoute } from "@tanstack/react-router"

const iframePath = resolve(
  process.cwd(),
  "public/storybook/effect-ui-kit/iframe.html"
)

export const Route = createFileRoute("/storybook/effect-ui-kit/iframe")({
  server: {
    handlers: {
      GET: async () =>
        new Response(await readFile(iframePath, "utf8"), {
          headers: {
            "Cache-Control": "no-cache",
            "Content-Type": "text/html; charset=utf-8"
          }
        })
    }
  }
})
