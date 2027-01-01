import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { createInterface } from "node:readline"
import { fileURLToPath } from "node:url"

const transport = fileURLToPath(new URL("transport.py", import.meta.url))

function safeLink(value: string, origin: string) {
  try {
    const link = new URL(value)
    if (
      link.origin !== origin ||
      link.protocol !== "http:" ||
      !["localhost", "127.0.0.1"].includes(link.hostname) ||
      link.username ||
      link.password ||
      link.pathname !== "/api/auth/magic-link/verify" ||
      link.hash ||
      !link.searchParams.get("token")
    )
      throw new Error("Invalid fixture destination")
    for (const key of [
      "callbackURL",
      "errorCallbackURL",
      "newUserCallbackURL"
    ]) {
      for (const target of link.searchParams.getAll(key)) {
        const redirect = new URL(target, origin)
        if (
          redirect.origin !== origin ||
          redirect.username ||
          redirect.password
        )
          throw new Error("Invalid fixture destination")
      }
    }
    return value
  } catch {
    throw new Error("Unexpected fixture verification URL")
  }
}

/** One recipient, one delivery, one private inbox per test. No HTTP inbox or credentials. */
export async function startLocalSmtp(
  python = process.env["EFFECTCN_SMTP_PYTHON"],
  email = `magic-${randomUUID()}@example.test`
) {
  if (!python)
    throw new Error("Set EFFECTCN_SMTP_PYTHON to the fixture venv interpreter")
  const launch = (args: string[]) => {
    const child = spawn(python, ["-I", "-B", transport, ...args], {
      stdio: ["pipe", "pipe", "ignore"]
    })
    child.stdin.on("error", () => {}) // Early child exit is reported by close.
    const closed = new Promise<number | null>((resolve) => {
      child.once("error", () => {
        resolve(null)
      })
      child.once("close", resolve)
    })
    return { child, closed }
  }
  const { child, closed } = launch(["listen", email])
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  async function nextLine() {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const result = await Promise.race([
        lines.next(),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(new Error("Local SMTP fixture timed out"))
          }, 5000)
        })
      ])
      if (result.done) throw new Error("Local SMTP fixture exited")
      return result.value
    } finally {
      clearTimeout(timer)
    }
  }
  async function close() {
    child.stdin.end()
    await closed
  }
  try {
    const port = Number(await nextLine())
    if (!Number.isInteger(port) || port < 1024 || port > 65_535)
      throw new Error("Invalid local SMTP port")
    return {
      email,
      close,
      async receive(message: { email: string; url: string }) {
        if (message.email !== email)
          throw new Error("Not the scoped fixture recipient")
        const sender = launch(["submit", email, String(port)])
        sender.child.stdin.end(JSON.stringify({ url: message.url }))
        if ((await sender.closed) !== 0)
          throw new Error("Local SMTP submission failed")
      },
      async readLink(origin: string) {
        const delivery: unknown = JSON.parse(await nextLine())
        if (
          !delivery ||
          typeof delivery !== "object" ||
          !("email" in delivery) ||
          !("url" in delivery) ||
          delivery.email !== email ||
          typeof delivery.url !== "string"
        )
          throw new Error("Unexpected fixture MIME")
        return safeLink(delivery.url, origin)
      }
    }
  } catch (error) {
    await close()
    throw error
  }
}
