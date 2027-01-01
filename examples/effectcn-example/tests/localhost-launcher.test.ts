import { spawn } from "node:child_process"
import { once } from "node:events"
import { createServer } from "node:net"
import { createInterface } from "node:readline"
import { setTimeout as delay } from "node:timers/promises"
import { expect, it } from "vitest"

it.each([
  { host: "localhost", flag: "--webauthn-localhost" },
  { host: "127.0.0.1", flag: "--no-inspect" }
])(
  "serves the Sign In document on $host with $flag",
  async ({ host, flag }) => {
    const reservation = createServer().listen(0, "127.0.0.1")
    await once(reservation, "listening")
    const address = reservation.address()
    reservation.close()
    await once(reservation, "close")
    if (!address || typeof address === "string") throw new Error("No TCP port")

    const url = `http://${host}:${address.port}/auth/sign-in`
    const child = spawn(
      "bun",
      [
        "--no-env-file",
        "server/run.ts",
        "--dev",
        flag,
        "--port",
        String(address.port)
      ],
      {
        env: { PATH: process.env["PATH"], AUTH_DATABASE: "fixture" },
        stdio: ["ignore", "pipe", "inherit"]
      }
    )
    const closed = once(child, "close")
    const output = createInterface({ input: child.stdout })
    const deadline = AbortSignal.timeout(30_000)
    try {
      const ready = async () => {
        for await (const line of output) {
          if (line.endsWith("/auth/sign-in")) return line
        }
        throw new Error("Launcher exited before reporting the Sign In URL")
      }
      expect(
        await Promise.race([
          ready(),
          once(deadline, "abort").then(() => {
            throw new Error("Startup timed out")
          })
        ])
      ).toBe(url)
      const response = await fetch(url, { redirect: "error", signal: deadline })
      expect(response.status).toBe(200)
      expect(response.headers.get("content-type")).toMatch(/^text\/html/iu)
      const html = await response.text()
      expect(html).toContain("<title>Sign In · EffectCN Example</title>")
      expect(html).toContain("/src/main.ts")
      process.stdout.write(
        `GET ${url}: ${response.status} ${response.headers.get("content-type")}; Sign In · EffectCN Example\n`
      )
    } finally {
      output.close()
      child.kill("SIGTERM")
      const graceful = await Promise.race([
        closed,
        delay(5000, false, { ref: false })
      ])
      if (!graceful) {
        child.kill("SIGKILL")
        await closed
      }
      // Vite closes its dev server and exits with 128 + SIGTERM (15).
      expect(graceful, "Launcher did not shut down cleanly").toStrictEqual([
        143,
        null
      ])
    }
  },
  40_000
)
