type TableStorageAdapter = {
  readonly read: (key: string) => string | null
  readonly write: (key: string, value: string) => void
}

function browserStorage(): TableStorageAdapter | undefined {
  if (typeof window === "undefined") return undefined
  return {
    read: (key) => window.localStorage.getItem(key),
    write: (key, value) => {
      window.localStorage.setItem(key, value)
    }
  }
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

// Installed files use the shared version-1 envelope and accept legacy unwrapped values.
function parseTableColumnVisibility(
  raw: string | null,
  allowed: readonly string[]
): Record<string, boolean> {
  if (!raw) return {}
  try {
    const value: unknown = JSON.parse(raw)
    if (!record(value)) return {}
    const columns =
      value["version"] === 1 && record(value["columns"])
        ? value["columns"]
        : value
    const result: Record<string, boolean> = {}
    for (const key of allowed) {
      const visible = columns[key]
      if (typeof visible === "boolean") result[key] = visible
    }
    return result
  } catch {
    return {}
  }
}

type Kind = "members" | "invitations"
export type PeopleColumns = {
  readonly showRole: boolean
  readonly showCreated: boolean
  readonly showStatus: boolean
}

const keys = {
  members: "better-auth-ui:organization-table:organizationMembers:columns",
  invitations:
    "better-auth-ui:organization-table:organizationInvitations:columns"
}

const defaults: PeopleColumns = {
  showRole: true,
  showCreated: true,
  showStatus: true
}

export function readPeopleColumns(
  kind: Kind,
  storage = browserStorage()
): PeopleColumns {
  try {
    const allowed =
      kind === "members" ? ["role"] : ["role", "createdAt", "status"]
    const columns = parseTableColumnVisibility(
      storage?.read(keys[kind]) ?? null,
      allowed
    )
    return {
      showRole: columns["role"] ?? true,
      showCreated: columns["createdAt"] ?? true,
      showStatus: columns["status"] ?? true
    }
  } catch {
    return defaults
  }
}

export function writePeopleColumns(
  kind: Kind,
  columns: PeopleColumns,
  storage: TableStorageAdapter | undefined = browserStorage()
): void {
  if (!storage) return
  try {
    // Other consumers of the shared member key can have an authorized Teams column.
    const visibility =
      kind === "members"
        ? {
            ...parseTableColumnVisibility(storage.read(keys.members), [
              "teams"
            ]),
            role: columns.showRole
          }
        : {
            role: columns.showRole,
            createdAt: columns.showCreated,
            status: columns.showStatus
          }
    storage.write(
      keys[kind],
      JSON.stringify({ columns: visibility, version: 1 })
    )
  } catch {
    // A disabled storage backend must not prevent a live column toggle.
  }
}
