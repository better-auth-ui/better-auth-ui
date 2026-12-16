import { API_KEY_TABLE_NAME } from "@better-auth/api-key"
import { DatabaseSync } from "node:sqlite"

const userTable = 'main."user"'
// @better-auth/api-key 1.7.2 uses referenceId for both kinds of owner; only
// the example's default, user-referencing configuration belongs to this slice.
const keyTable = `main."${API_KEY_TABLE_NAME}"`
const personal = `"configId" = 'default'`
const triggerDefinitions = {
  fixture_delete_personal_keys: `AFTER DELETE ON ${userTable}
    BEGIN
      DELETE FROM "${API_KEY_TABLE_NAME}" WHERE ${personal} AND "referenceId" = OLD."id";
    END`,
  fixture_guard_new_personal_key: `BEFORE INSERT ON ${keyTable}
    WHEN NEW.${personal} AND NOT EXISTS (SELECT 1 FROM ${userTable} WHERE "id" = NEW."referenceId")
    BEGIN SELECT RAISE(ABORT, 'Personal key owner is missing'); END`,
  fixture_guard_moved_personal_key: `BEFORE UPDATE OF "referenceId", "configId" ON ${keyTable}
    WHEN NEW.${personal} AND NOT EXISTS (SELECT 1 FROM ${userTable} WHERE "id" = NEW."referenceId")
    BEGIN SELECT RAISE(ABORT, 'Personal key owner is missing'); END`
}
const triggers = Object.entries(triggerDefinitions).map(
  ([name, definition]) => ({
    name,
    sql: `CREATE TRIGGER "${name}" ${definition}`
  })
)

function fixtureError() {
  return new Error(
    "Personal API key cleanup requires the migrated disposable SQLite fixture."
  )
}

/** Prepare before or after migrations; install only after the canonical plugin schema exists. */
export function createFixtureDeleteCleanup(database: DatabaseSync) {
  if (!(database instanceof DatabaseSync) || database.location() !== null) {
    throw fixtureError()
  }
  function ready() {
    const statement = database.prepare(
      "SELECT sql FROM main.sqlite_schema WHERE type = 'trigger' AND name = ?"
    )
    return triggers.every(
      ({ name, sql }) => statement.get(name)?.["sql"] === sql
    )
  }
  function install() {
    if (ready()) return
    const userId = database
      .prepare(
        "SELECT pk FROM pragma_table_info('user', 'main') WHERE name = 'id'"
      )
      .get()
    const keyColumns = database
      .prepare(
        `SELECT count(*) AS total FROM pragma_table_info(?, 'main') WHERE name IN ('configId', 'referenceId') AND type = 'TEXT' AND "notnull" = 1`
      )
      .get(API_KEY_TABLE_NAME)
    if (userId?.["pk"] !== 1 || keyColumns?.["total"] !== 2)
      throw fixtureError()
    const orphan = database
      .prepare(`SELECT 1 FROM ${keyTable} AS k WHERE k.${personal}
      AND NOT EXISTS (SELECT 1 FROM ${userTable} AS u WHERE u."id" = k."referenceId") LIMIT 1`)
      .get()
    if (orphan) throw fixtureError()

    // Trigger effects are part of the user DELETE statement. No pre-deletion
    // key mutation is needed, and SQLite serializes insertion with that delete.
    database.exec("SAVEPOINT fixture_personal_key_cleanup")
    try {
      for (const { sql } of triggers) database.exec(sql)
      if (!ready()) throw fixtureError()
      database.exec("RELEASE fixture_personal_key_cleanup")
    } catch {
      database.exec(
        "ROLLBACK TO fixture_personal_key_cleanup; RELEASE fixture_personal_key_cleanup"
      )
      throw fixtureError()
    }
  }
  function ownerRemoved(ownerId: string) {
    return !database
      .prepare(`SELECT 1 FROM ${userTable} WHERE "id" = ?
      UNION ALL SELECT 1 FROM ${keyTable} WHERE ${personal} AND "referenceId" = ? LIMIT 1`)
      .get(ownerId, ownerId)
  }
  return { install, ready, ownerRemoved }
}
