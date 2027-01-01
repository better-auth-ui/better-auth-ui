import { neon } from "@neondatabase/serverless"
import { getTableColumns, getTableName } from "drizzle-orm"
import { drizzle } from "drizzle-orm/neon-http"
import * as neonSchema from "./neon-schema.ts"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { Array } from "effect"

export { neonSchema }

export function verifyNeonTarget(env: NodeJS.ProcessEnv) {
  const url = globalThis.URL.parse(env["DATABASE_URL"] ?? "")
  const approvedHost = env["NEON_APPROVED_HOST"]
  const approvedDatabase = env["NEON_APPROVED_DATABASE"]
  if (
    !url ||
    !approvedHost ||
    !approvedDatabase ||
    !Array.contains(["postgres:", "postgresql:"], url.protocol) ||
    url.hostname !== approvedHost ||
    !url.hostname.endsWith(".neon.tech") ||
    url.pathname !== `/${encodeURIComponent(approvedDatabase)}`
  ) {
    throw new Error(
      "DATABASE_URL does not match the explicitly approved Neon host and database."
    )
  }
  return url.href
}

export async function openNeon(env: NodeJS.ProcessEnv) {
  const connection = verifyNeonTarget(env)
  const sql = neon(connection)
  let columns: { table_name: string; column_name: string }[]
  try {
    columns = Array.map(
      await sql`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = ANY(${Array.map(Object.values(neonSchema), getTableName)})
    `,
      (row) => ({
        table_name: globalThis.String(row["table_name"]),
        column_name: globalThis.String(row["column_name"])
      })
    )
  } catch {
    throw new Error(
      "Unable to inspect the approved Neon schema; check connectivity and the role's read permissions."
    )
  }

  verifyNeonColumns(columns)
  return drizzleAdapter(drizzle(sql), {
    provider: "pg",
    schema: neonSchema,
    usePlural: true
  })
}

export function verifyNeonColumns(
  columns: readonly { table_name: string; column_name: string }[]
) {
  const found = new Set(
    Array.map(
      columns,
      ({ table_name, column_name }) => `${table_name}.${column_name}`
    )
  )
  const missing = Array.flatMap(Object.values(neonSchema), (table) => {
    const name = getTableName(table)
    const tableColumns = Object.values<{ name: string }>(getTableColumns(table))
    const qualified = Array.map(
      tableColumns,
      (column) => `${name}.${column.name}`
    )
    return Array.filter(qualified, (column) => !found.has(column))
  })
  if (Array.isReadonlyArrayNonEmpty(missing)) {
    throw new Error(`Missing Neon schema columns: ${missing.join(", ")}`)
  }
}
