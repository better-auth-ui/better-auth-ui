import { Array } from "effect"
import { createLocalAccountIssuer } from "@better-auth/core/db"
import type { DBAdapter } from "@better-auth/core/db/adapter"
import { APIError } from "better-auth/api"
import { getAdapter } from "better-auth/db/adapter"
import { getMigrations } from "better-auth/db/migration"
import { username } from "better-auth/plugins/username"
import { DatabaseSync } from "node:sqlite"
import { expect, test } from "vitest"
import { createFixturePasswordRecoveryLinkWriteGuard } from "../server/fixture-password-recovery-link-write-guard"

const providerId = "credential"
const issuer = createLocalAccountIssuer(providerId)
const otherIssuer = createLocalAccountIssuer("fixture-provider")

async function withMigratedAdapter(
  run: (sqlite: DatabaseSync, adapter: DBAdapter) => Promise<void>
) {
  const sqlite = new DatabaseSync(":memory:")
  const options = {
    database: sqlite,
    logger: { disabled: true },
    plugins: [username()]
  }
  try {
    const { runMigrations } = await getMigrations(options)
    await runMigrations()
    await run(sqlite, await getAdapter(options))
  } finally {
    sqlite.close()
  }
}

async function createUser(adapter: DBAdapter, name: string) {
  const { id }: { id: unknown } = await adapter.create({
    model: "user",
    data: { name, email: `${name}@example.test`, emailVerified: false }
  })
  if (typeof id !== "string") throw new TypeError("Missing synthetic user ID")
  return id
}

function account(
  userId: string,
  {
    password,
    accountId = userId
  }: {
    readonly password: string | null
    readonly accountId?: string
  }
) {
  const timestamp = new Date("2026-01-01T00:00:00.000Z")
  return {
    userId,
    accountId,
    providerId,
    issuer,
    password,
    createdAt: timestamp,
    updatedAt: timestamp
  }
}

function totalChanges(sqlite: DatabaseSync) {
  const count = sqlite.prepare("SELECT total_changes() AS count").get()?.[
    "count"
  ]
  if (typeof count !== "number")
    throw new TypeError("Missing SQLite write count")
  return count
}

async function expectDenied(operation: Promise<number>) {
  const error: unknown = await operation.then(
    () => undefined,
    (cause: unknown) => cause
  )
  expect(error instanceof APIError).toBe(true)
  if (!(error instanceof APIError)) {
    return
  }

  expect(error.statusCode).toBe(400)
  expect(error.body?.message).toBe("Password recovery not confirmed")
  expect(error.cause).toBeUndefined()
}

type SelectorField = "userId" | "providerId" | "issuer" | "accountId"

type Case = {
  state: string
  password: string | null | undefined
  allowed: boolean
  duplicate?: boolean
  differentField?: SelectorField
}

const cases: Case[] = [
  {
    state: "existing nonempty password",
    password: "synthetic-old-value",
    allowed: true
  },
  {
    state: "duplicate credentials",
    password: "synthetic-old-value",
    allowed: false,
    duplicate: true
  },
  { state: "absent credential", password: undefined, allowed: false },
  { state: "null password", password: null, allowed: false },
  { state: "empty password", password: "", allowed: false },
  ...Array.map(
    ["userId", "providerId", "issuer", "accountId"] as const,
    (differentField) => ({
      state: `one differing ${differentField}`,
      password: "synthetic-old-value",
      allowed: false,
      differentField
    })
  )
]

test.each(
  (["root", "transaction"] as const).flatMap((mode) =>
    cases.map((entry) => ({ entry, mode }))
  )
)(
  "$mode: guarded write with $entry.state",
  async ({ mode, entry: { password, allowed, differentField, duplicate } }) => {
    await withMigratedAdapter(async (sqlite, adapter) => {
      const userId = await createUser(adapter, "target")
      const neighbor = await createUser(adapter, "neighbor")
      if (password !== undefined) {
        const data = account(userId, { password })
        if (differentField) {
          const alternatives = {
            userId: neighbor,
            providerId: "fixture-provider",
            issuer: otherIssuer,
            accountId: "fixture-alternate-account"
          }
          data[differentField] = alternatives[differentField]
        }
        await adapter.create({ model: "account", data })
        if (duplicate)
          await adapter.create({
            model: "account",
            data: {
              ...data,
              issuer: otherIssuer,
              password: "synthetic-second-value"
            }
          })
      }
      await adapter.create({
        model: "account",
        data: account(neighbor, { password: "synthetic-neighbor" })
      })
      const guard = createFixturePasswordRecoveryLinkWriteGuard(() => ({
        path: "/reset-password",
        method: "POST"
      }))
      const protectedAdapter = guard.wrapAdapter(adapter, sqlite)
      const assertWrite = async (active: Pick<DBAdapter, "updateMany">) => {
        expect(sqlite.isTransaction).toBe(mode === "transaction")
        const update = () =>
          active.updateMany({
            model: "account",
            where: [
              { field: "userId", value: userId },
              { field: "providerId", value: providerId },
              { field: "issuer", value: issuer },
              { field: "accountId", value: userId }
            ],
            update: { password: "synthetic-new-value" }
          })
        const changes = totalChanges(sqlite)
        await expectDenied(update())
        expect(totalChanges(sqlite)).toBe(changes)
        await guard.runScoped(async () => {
          const result = allowed ? await update() : undefined
          if (!allowed) await expectDenied(update())
          expect(result).toBe(allowed ? 1 : undefined)
        })
        expect(totalChanges(sqlite)).toBe(changes + (allowed ? 1 : 0))
        const row = duplicate
          ? sqlite
              .prepare(
                `SELECT COUNT(*) AS rows, COUNT(DISTINCT password) AS distinctValues FROM account WHERE userId = ? AND password IN (?, ?)`
              )
              .get(userId, password ?? "", "synthetic-second-value")
          : undefined
        expect(row?.["rows"]).toBe(duplicate ? 2 : undefined)
        expect(row?.["distinctValues"]).toBe(duplicate ? 2 : undefined)
      }
      expect(sqlite.isTransaction).toBe(false)
      if (mode === "transaction")
        await protectedAdapter.transaction(assertWrite)
      else await assertWrite(protectedAdapter)
      expect(sqlite.isTransaction).toBe(false)
    })
  }
)
