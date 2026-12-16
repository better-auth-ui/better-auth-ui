import {
  apiKeyPlugin,
  makePersonalApiKeyClientAdapter,
  makeApiKeys,
  type PersonalApiKeyClient
} from "../../components/auth/api-key-plugin"

function sampleRow(
  id: string,
  name: string,
  createdAt: string,
  expiresAt: string | null
) {
  return {
    id,
    name,
    createdAt,
    expiresAt,
    configId: "default",
    start: "sample",
    enabled: true,
    requestCount: 0
  }
}

export type PreviewScenario = "manager" | "populated"

const ok = <A>(data: A) => Promise.resolve({ data, error: null })

export function makePreviewPersonalKeys(scenario: PreviewScenario) {
  const initial =
    scenario === "populated"
      ? [
          sampleRow(
            "production",
            "Production",
            "2026-02-04T16:45:00Z",
            "2026-10-10T10:30:00Z"
          ),
          sampleRow("staging", "Staging", "2026-01-12T10:30:00Z", null)
        ]
      : []
  const rows = new Map(initial.map((row) => [row.id, row]))
  let sequence = 0
  const apiKey: PersonalApiKeyClient["apiKey"] = {
    list({ query: { offset, limit, sortBy, sortDirection } }) {
      const ordered = [...rows.values()].sort(
        (left, right) =>
          left[sortBy].localeCompare(right[sortBy]) *
          (sortDirection === "asc" ? 1 : -1)
      )
      return ok({ apiKeys: ordered.slice(offset, offset + limit) })
    },
    create({ name, expiresIn }) {
      const id = `sample-${++sequence}`
      const created = Date.UTC(2026, 5, 1, 0, 0, sequence)
      rows.set(
        id,
        sampleRow(
          id,
          name ?? "",
          new Date(created).toISOString(),
          expiresIn ? new Date(created + expiresIn * 1000).toISOString() : null
        )
      )
      return ok({ key: "preview-only-not-a-credential" })
    },
    update({ keyId, name }) {
      const row = rows.get(keyId)
      if (!row)
        return Promise.resolve({ data: null, error: "Unknown sample row" })
      rows.set(keyId, { ...row, name })
      return ok({ id: keyId, name })
    },
    delete({ keyId }) {
      return ok({ success: rows.delete(keyId) })
    }
  }
  return makeApiKeys({
    personal: makePersonalApiKeyClientAdapter({ apiKey }, apiKeyPlugin())
  })
}
