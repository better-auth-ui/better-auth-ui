import { spawn } from "node:child_process"
import { once } from "node:events"
import { createInterface } from "node:readline"
import { setTimeout as delay } from "node:timers/promises"

export async function startPasskeyCli(port: number) {
  const origin = `http://localhost:${port}`
  const child = spawn(
    "bun",
    [
      "--no-env-file",
      "server/run.ts",
      "--dev",
      "--webauthn-localhost",
      "--port",
      String(port)
    ],
    {
      env: { PATH: process.env["PATH"], AUTH_DATABASE: "fixture" },
      stdio: ["ignore", "pipe", "ignore"]
    }
  )
  const closed = once(child, "close")
  const lines = createInterface({ input: child.stdout })
  const close = async () => {
    lines.close()
    child.kill("SIGTERM")
    const graceful = await Promise.race([
      closed,
      delay(5000, false, { ref: false })
    ])
    if (!graceful) {
      child.kill("SIGKILL")
      await closed
      throw new Error("Passkey launcher failed to shut down gracefully")
    }
  }
  try {
    const ready = async () => {
      for await (const line of lines) {
        if (line === `${origin}/auth/sign-in`) return
      }
      throw new Error("Passkey launcher exited before reporting its URL")
    }
    await Promise.race([
      ready(),
      delay(30_000, null, { ref: false }).then(() => {
        throw new Error("Passkey launcher startup timed out")
      })
    ])
    return { origin, close }
  } catch (error) {
    await close()
    throw error
  }
}
