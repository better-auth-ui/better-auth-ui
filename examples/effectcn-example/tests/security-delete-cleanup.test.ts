import { randomUUID } from "node:crypto"
import { DatabaseSync } from "node:sqlite"
import { betterAuth } from "better-auth"
import { getMigrations } from "better-auth/db/migration"
import { expect, test } from "vitest"
import { createFixtureDeleteCleanup } from "../server/security-delete-cleanup.ts"
import { personalApiKeyPlugin } from "../server/security-personal-keys.ts"

async function openFixture() {
  const database = new DatabaseSync(":memory:")
  try {
    const plugin = personalApiKeyPlugin()
    const options = {
      database,
      baseURL: "http://127.0.0.1:4102",
      secret: randomUUID(),
      logger: { disabled: true },
      emailAndPassword: { enabled: true },
      plugins: [plugin] satisfies [typeof plugin]
    }
    const { runMigrations } = await getMigrations(options)
    await runMigrations()
    const { api } = betterAuth(options)
    return { database, api }
  } catch (error) {
    database.close()
    throw error
  }
}

test("fails closed on an unmigrated database and installs idempotently after migrations", async () => {
  using fresh = new DatabaseSync(":memory:")
  const cleanup = createFixtureDeleteCleanup(fresh)
  expect(cleanup.ready()).toBe(false)
  expect(() => {
    cleanup.install()
  }).toThrow(
    "Personal API key cleanup requires the migrated disposable SQLite fixture."
  )
  expect(cleanup.ready()).toBe(false)
  const { database } = await openFixture()
  using migrated = database
  const migratedCleanup = createFixtureDeleteCleanup(migrated)
  migratedCleanup.install()
  migratedCleanup.install()
  expect(migratedCleanup.ready()).toBe(true)
})

test("SQLite rolls back a failed user DELETE and the real provider cannot issue orphan keys", async () => {
  const { database, api } = await openFixture()
  using sqlite = database
  const cleanup = createFixtureDeleteCleanup(sqlite)
  cleanup.install()
  const { user } = await api.signUpEmail({
    body: {
      email: `${randomUUID()}@synthetic.invalid`,
      password: randomUUID(),
      name: "Cleanup fixture"
    }
  })
  const issue = async () => {
    await api.createApiKey({
      body: { configId: "default", userId: user.id, name: "Synthetic key" }
    })
  }
  await issue()
  const count = sqlite.prepare(
    'SELECT count(*) AS total FROM "apikey" WHERE "referenceId" = ?'
  )
  const keyCount = () => count.get(user.id)?.["total"]
  const deleteUser = sqlite.prepare('DELETE FROM "user" WHERE "id" = ?')
  expect(keyCount()).toBe(1)
  sqlite.exec(`CREATE TRIGGER fixture_abort_key_delete AFTER DELETE ON "apikey"
    BEGIN SELECT RAISE(ABORT, 'Synthetic failure'); END`)
  expect(() => deleteUser.run(user.id)).toThrow("Synthetic failure")
  expect(keyCount()).toBe(1)
  expect(cleanup.ownerRemoved(user.id)).toBe(false)
  sqlite.exec("DROP TRIGGER fixture_abort_key_delete")
  expect(deleteUser.run(user.id).changes).toBe(1)
  expect(cleanup.ownerRemoved(user.id)).toBe(true)
  const issued = await issue().then(
    () => true,
    () => false
  )
  expect(issued).toBe(false)
  expect(keyCount()).toBe(0)
})
