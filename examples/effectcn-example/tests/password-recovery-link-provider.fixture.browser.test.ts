import { Array } from "effect"
import { tryGetCurrentAuthEndpointContext } from "@better-auth/core/context"
import type {
  DBAdapter,
  DBTransactionAdapter
} from "@better-auth/core/db/adapter"
import { betterAuth, type BetterAuthPlugin } from "better-auth"
import { getMigrations } from "better-auth/db/migration"
import { SecureRandom } from "effect/crypto"
import { DatabaseSync } from "node:sqlite"
import { expect, test } from "vitest"
import { createFixturePasswordRecoveryLinkPolicy } from "../server/fixture-password-recovery-link-policy"

const origin = "http://127.0.0.1:3100"
const previousPassword = "synthetic-previous-password"
const newPassword = "synthetic-replacement-password"

async function privateOperation<T>(label: string, run: () => Promise<T>) {
  try {
    return await run()
  } catch {
    // Never let the runner render a provider error, headers or input.
    throw new Error(`Isolated provider fixture failed: ${label}`)
  }
}

function interceptDiagnostics() {
  // The two fixture cases run serially in this worker. Discard diagnostic
  // values rather than recording spy arguments or forwarding streams.
  let count = 0
  const increment = () => {
    count++
  }
  const methods = [
    "error",
    "warn",
    "log",
    "info",
    "debug",
    "trace",
    "dir"
  ] as const
  const original = Array.map(methods, (method) => console[method])
  const { stdout, stderr } = process
  const stdoutWrite = Object.getOwnPropertyDescriptor(stdout, "write")
  const stderrWrite = Object.getOwnPropertyDescriptor(stderr, "write")
  type WriteCallback = (error?: Error | null) => void
  const discard: typeof stdout.write = (
    _chunk: unknown,
    encodingOrCallback?: BufferEncoding | WriteCallback,
    callback?: WriteCallback
  ) => {
    increment()
    const done =
      typeof encodingOrCallback === "function" ? encodingOrCallback : callback
    if (done) queueMicrotask(done)
    return true
  }
  for (const method of methods) console[method] = increment
  stdout.write = discard
  stderr.write = discard
  return () => {
    for (const [index, method] of methods.entries()) {
      const saved = original[index]
      if (saved) console[method] = saved
    }
    if (stdoutWrite) Object.defineProperty(stdout, "write", stdoutWrite)
    else Reflect.deleteProperty(stdout, "write")
    if (stderrWrite) Object.defineProperty(stderr, "write", stderrWrite)
    else Reflect.deleteProperty(stderr, "write")
    return count
  }
}

type WriteWitness = {
  attempts: number
  guarded: boolean
  count: number
  revokesSessions: boolean
}

function observeCredentialWrites(
  adapter: DBTransactionAdapter,
  witness: WriteWitness
) {
  return {
    ...adapter,
    async updateMany(input: Parameters<DBAdapter["updateMany"]>[0]) {
      const endpoint = tryGetCurrentAuthEndpointContext()
      const isConfirmation =
        endpoint?.path === "/reset-password" && endpoint.method === "POST"
      if (!isConfirmation || input.model !== "account") {
        return adapter.updateMany(input)
      }

      witness.attempts++
      witness.revokesSessions =
        endpoint.context.options.emailAndPassword
          ?.revokeSessionsOnPasswordReset === true
      witness.guarded = Array.every([null, ""], (value) =>
        Array.some(
          input.where,
          (clause) =>
            clause.field === "password" &&
            clause.operator === "ne" &&
            clause.value === value &&
            (clause.connector ?? "AND") === "AND"
        )
      )
      const count = await adapter.updateMany(input)
      witness.count = count
      return count
    }
  } satisfies DBTransactionAdapter
}

function sessionCount(sqlite: DatabaseSync, email: string) {
  const count = sqlite
    .prepare(`
    SELECT count(*) AS count FROM "session" AS sessions
    JOIN "user" AS users ON sessions.userId = users.id WHERE users.email = ?
  `)
    .get(email)?.["count"]
  if (typeof count !== "number")
    throw new TypeError("Missing fixture session count")
  return count
}

test.each([false, true])(
  "provider confirmation revokes only target sessions and preserves emailVerified=%s",
  async (verified) => {
    if (
      Array.some(
        ["DEBUG", "DEBUG_FILE", "NODE_DEBUG", "NODE_DEBUG_NATIVE", "PWDEBUG"],
        (name) => globalThis.Boolean(process.env[name])
      )
    ) {
      throw new Error("Disable debug diagnostics for the private fixture")
    }
    const sqlite = new DatabaseSync(":memory:")
    const issuance: { count: number; token?: string } = { count: 0 }
    const write: WriteWitness = {
      attempts: 0,
      guarded: false,
      count: 0,
      revokesSessions: false
    }
    const policy = createFixturePasswordRecoveryLinkPolicy()
    const observation = {
      id: "fixture-recovery-write-witness",
      init({ adapter }) {
        return {
          context: {
            adapter: {
              ...observeCredentialWrites(adapter, write),
              transaction: (run) =>
                adapter.transaction((trx) =>
                  run(observeCredentialWrites(trx, write))
                )
            } satisfies DBAdapter
          }
        }
      }
    } satisfies BetterAuthPlugin
    const email = "recovery@example.test"
    const unrelatedEmail = "unrelated@example.test"
    const options = {
      baseURL: origin,
      secret: Buffer.from(SecureRandom.randomBytesUnsafe(32)).toString("hex"),
      database: sqlite,
      logger: { disabled: true },
      telemetry: { enabled: false },
      plugins: [observation, policy.plugin],
      emailAndPassword: {
        enabled: true,
        autoSignIn: false,
        revokeSessionsOnPasswordReset: false,
        sendResetPassword: ({ token }: { token: string }) => {
          issuance.count++
          issuance.token = token
          return Promise.resolve()
        }
      }
    }
    const restoreDiagnostics = interceptDiagnostics()
    try {
      await privateOperation("migration", async () => {
        const { runMigrations } = await getMigrations(options)
        await runMigrations()
      })
      const auth = betterAuth(options)
      const signUp = (address: string) =>
        privateOperation("seed signup", async () => {
          await auth.api.signUpEmail({
            body: {
              email: address,
              name: "Recovery fixture",
              password: previousPassword
            }
          })
        })
      const startSession = (address: string) =>
        privateOperation("seed session", async () => {
          const { headers } = await auth.api.signInEmail({
            body: { email: address, password: previousPassword },
            returnHeaders: true
          })
          const cookie = Array.map(
            headers.getSetCookie(),
            (value) => value.split(";", 1)[0]
          ).join("; ")
          if (!cookie) throw new Error("Missing fixture session cookie")
          return new Headers({ cookie })
        })
      const getSession = (headers: Headers) =>
        auth.api.getSession({
          headers,
          query: { disableCookieCache: true, disableRefresh: true }
        })
      const isSignedIn = (address: string, headers: Headers) =>
        privateOperation(
          "read fixture session",
          async () => (await getSession(headers))?.user.email === address
        )
      const isSignedOut = (headers: Headers) =>
        privateOperation(
          "check revoked session",
          async () => (await getSession(headers)) === null
        )
      await signUp(email)
      await signUp(unrelatedEmail)
      const seedChanges = sqlite
        .prepare('UPDATE "user" SET emailVerified = ? WHERE email = ?')
        .run(verified ? 1 : 0, email).changes
      expect(globalThis.Number(seedChanges)).toBe(1)
      const first = await startSession(email)
      const second = await startSession(email)
      const unrelated = await startSession(unrelatedEmail)
      expect(Object.is(first.get("cookie"), second.get("cookie"))).toBe(false)
      expect(await isSignedIn(email, first)).toBe(true)
      expect(await isSignedIn(email, second)).toBe(true)
      expect(await isSignedIn(unrelatedEmail, unrelated)).toBe(true)
      expect(sessionCount(sqlite, email)).toBe(2)
      expect(sessionCount(sqlite, unrelatedEmail)).toBe(1)
      const acknowledged = await privateOperation("request", async () => {
        const result = await auth.api.requestPasswordReset({ body: { email } })
        const status: unknown = result.status
        return status === true
      })
      expect(acknowledged).toBe(true)
      expect(issuance.count).toBe(1)
      expect(write.attempts).toBe(0)
      const { token } = issuance
      delete issuance.token
      if (typeof token !== "string")
        throw new TypeError("Missing private issuance")

      const globalRevocationEnabled = () =>
        privateOperation(
          "read fixture policy",
          async () =>
            (await auth.$context).options.emailAndPassword
              .revokeSessionsOnPasswordReset
        )
      expect(await globalRevocationEnabled()).toBe(false)
      const confirm = () =>
        privateOperation("confirmation", () =>
          policy.runScoped(async () => {
            // Exercise the pinned HTTP handler, without creating a listener.
            const reply = await auth.handler(
              new globalThis.Request(`${origin}/api/auth/reset-password`, {
                method: "POST",
                headers: { Origin: origin, "Content-Type": "application/json" },
                body: JSON.stringify({ token, newPassword }),
                redirect: "error"
              })
            )
            const result: unknown = await reply.json()
            return {
              status: reply.status,
              accepted:
                typeof result === "object" &&
                result !== null &&
                "status" in result &&
                result.status === true,
              setsCookie: reply.headers.has("set-cookie"),
              redirects: reply.redirected || reply.headers.has("location")
            }
          })
        )
      // 1.7.30 permits duplicate credential identities. A rejected confirmation
      // must leave both credentials, the token and every session untouched.
      const copied = sqlite
        .prepare(`INSERT INTO account (id, accountId, providerId, userId, password, createdAt, updatedAt)
        SELECT 'fixture-duplicate', accountId, providerId, userId, password, createdAt, updatedAt FROM account
        WHERE userId = (SELECT id FROM user WHERE email = ?) AND providerId = 'credential'`)
        .run(email)
      expect(Number(copied.changes)).toBe(1)
      const changes = () =>
        sqlite.prepare("SELECT total_changes() AS n").get()?.["n"]
      const before = changes()
      expect(await confirm()).toStrictEqual({
        status: 400,
        accepted: false,
        setsCookie: false,
        redirects: false
      })
      expect(changes()).toBe(before)
      expect(write.attempts).toBe(0)
      expect(sessionCount(sqlite, email)).toBe(2)
      expect(
        Number(
          sqlite
            .prepare("DELETE FROM account WHERE id = 'fixture-duplicate'")
            .run().changes
        )
      ).toBe(1)
      const confirmed = await confirm()
      expect(confirmed).toStrictEqual({
        status: 200,
        accepted: true,
        setsCookie: false,
        redirects: false
      })
      expect(await globalRevocationEnabled()).toBe(false)
      expect(write).toStrictEqual({
        attempts: 1,
        guarded: true,
        count: 1,
        revokesSessions: true
      })
      expect(sessionCount(sqlite, email)).toBe(0)
      expect(sessionCount(sqlite, unrelatedEmail)).toBe(1)
      expect(await isSignedOut(first)).toBe(true)
      expect(await isSignedOut(second)).toBe(true)
      expect(await isSignedIn(unrelatedEmail, unrelated)).toBe(true)
      await startSession(unrelatedEmail)
      const unchangedEmailState = await privateOperation(
        "explicit sign in",
        async () => {
          const result = await auth.api.signInEmail({
            body: { email, password: newPassword }
          })
          return (
            result.user.email === email &&
            result.user.emailVerified === verified
          )
        }
      )
      expect(unchangedEmailState).toBe(true)
      expect(await globalRevocationEnabled()).toBe(false)
    } finally {
      delete issuance.token
      try {
        sqlite.close()
      } finally {
        expect.soft(restoreDiagnostics()).toBe(0)
      }
    }
  }
)
