import { Effect, Option, Schema } from "effect"
import { BrowserHost } from "effect/ui/html"
import {
  apiKeyPlugin,
  makePersonalApiKeyClientAdapter,
  makeApiKeys,
  type PersonalApiKeyClient
} from "./components/auth/api-key-plugin"
import type { OrganizationKeySettings } from "./components/auth/organization-api-keys/client"
import { configureOrganizationApiKeys } from "./components/auth/organization-api-keys"
import {
  KeyPage,
  KeyRow,
  personalApiKeysPath,
  personalApiKeyPageSize
} from "./components/auth/personal-api-keys/contract"

export const fixtureApiKeyPlugin = apiKeyPlugin({
  organization: true,
  configurations: [
    { id: "default", label: "Personal", organization: false },
    { id: "organization", label: "Organization", organization: true }
  ]
})
type Plugin = ReturnType<typeof apiKeyPlugin>
const PluginOptions = Schema.Struct({
  organization: Schema.Boolean,
  pageSize: Schema.Number,
  configurations: Schema.mutable(
    Schema.Array(
      Schema.Struct({
        id: Schema.String,
        label: Schema.String,
        organization: Schema.optionalKey(Schema.Boolean)
      })
    )
  ),
  localization: Schema.Record(Schema.String, Schema.String),
  keyExpiration: Schema.Union([
    Schema.Literal(false),
    Schema.Struct({
      intervals: Schema.Array(Schema.Number),
      defaultInterval: Schema.NullOr(Schema.Number),
      allowNever: Schema.Boolean
    })
  ])
})
export function registeredApiKeys(settings: {
  plugins: readonly { id: string }[]
}) {
  const plugin = settings.plugins.find((p) => p.id === apiKeyPlugin.id)
  return Schema.decodeUnknownOption(PluginOptions)(plugin).pipe(
    Option.map((options) => apiKeyPlugin(options)),
    Option.getOrUndefined
  )
}
const Access = Schema.Struct({
  organizationId: Schema.String,
  role: Schema.String,
  read: Schema.Boolean,
  create: Schema.Boolean,
  update: Schema.Boolean,
  delete: Schema.Boolean
})
const ScopedPage = Schema.Struct({
  hasNext: Schema.Boolean,
  rows: Schema.Array(
    Schema.Struct({
      ...KeyRow.fields,
      referenceId: Schema.String,
      configId: Schema.String
    })
  )
})
const confirmation = Schema.Struct({ confirmed: Schema.Literal(true) })
class FixtureKeyError extends Error {
  readonly status: number
  constructor(status: number) {
    super("API key request unavailable")
    this.name = "FixtureKeyError"
    this.status = status
  }
}
async function request(
  path: string,
  signal: AbortSignal,
  body?: object
): Promise<unknown> {
  const response = await fetch(path, {
    signal,
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
    ...(body && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    })
  })
  if (!response.ok) throw new FixtureKeyError(response.status)
  return response.json()
}
function writes(path: string, expected: string) {
  const assertConfig = (configId: string) => {
    if (configId !== expected) throw new FixtureKeyError(403)
  }
  return {
    async create({ configId, name, expiresIn, fetchOptions: { signal } }) {
      assertConfig(configId)
      const result = await request(path, signal, {
        action: "create",
        name,
        expiration:
          expiresIn === undefined ? "never" : String(expiresIn / 86_400)
      })
      if (
        !result ||
        typeof result !== "object" ||
        !("key" in result) ||
        typeof result.key !== "string"
      )
        throw new FixtureKeyError(503)
      return { data: { key: result.key }, error: null }
    },
    async update({ configId, keyId, name, fetchOptions: { signal } }) {
      assertConfig(configId)
      Schema.decodeUnknownSync(confirmation)(
        await request(path, signal, { action: "rename", id: keyId, name })
      )
      return { data: { id: keyId, name }, error: null }
    },
    async delete({ configId, keyId, fetchOptions: { signal } }) {
      assertConfig(configId)
      Schema.decodeUnknownSync(confirmation)(
        await request(path, signal, { action: "delete", id: keyId })
      )
      return { data: { success: true }, error: null }
    }
  } satisfies Omit<PersonalApiKeyClient["apiKey"], "list">
}
type ListInput = Parameters<PersonalApiKeyClient["apiKey"]["list"]>[0]
// The fixture exposes fixed-size masked pages. The plugin asks for offset/limit,
// including one look-ahead row, and may configure a different display page size.
async function windowOfRows<R extends typeof KeyRow.Type>(
  path: string,
  { query, fetchOptions: { signal } }: ListInput,
  decode: (input: unknown) => { rows: readonly R[]; hasNext: boolean }
) {
  let page = Math.floor(query.offset / personalApiKeyPageSize)
  let skip = query.offset % personalApiKeyPageSize
  const rows: R[] = []
  while (rows.length < query.limit) {
    const search = new URLSearchParams({
      page: String(page),
      sort: `${query.sortBy}:${query.sortDirection}`
    })
    const next = decode(await request(`${path}?${search}`, signal))
    rows.push(...next.rows.slice(skip, skip + query.limit - rows.length))
    if (!next.hasNext || next.rows.length === 0) break
    page++
    skip = 0
  }
  return rows.map((row) =>
    Object.assign(row, { start: row.mask.replace(/\*+$/u, "") })
  )
}
export function fixturePersonalApiKeys(options: Plugin) {
  const apiKey: PersonalApiKeyClient["apiKey"] = {
    ...writes(personalApiKeysPath, "default"),
    async list(input) {
      if (input.query.configId !== "default") throw new FixtureKeyError(403)
      const rows = await windowOfRows(
        personalApiKeysPath,
        input,
        Schema.decodeUnknownSync(KeyPage)
      )
      return {
        data: {
          apiKeys: rows.map((row) =>
            Object.assign(row, { configId: "default" })
          )
        },
        error: null
      }
    }
  }
  return makeApiKeys({
    personal: makePersonalApiKeyClientAdapter({ apiKey }, options)
  })
}
export function mountOrganizationKeys(
  root: HTMLElement,
  id: string,
  organizationSlug: string,
  options: Plugin
) {
  return Effect.gen(function* () {
    const path = `/api/auth/security-settings/organization-api-keys/${encodeURIComponent(id)}`
    const access = yield* Effect.tryPromise((signal) =>
      request(`${path}/access`, signal).then(Schema.decodeUnknownSync(Access))
    ).pipe(Effect.orElseSucceed(() => null))
    if (!access?.read || access.organizationId !== id) return
    let current = true
    const client: OrganizationKeySettings["client"] = {
      apiKey: {
        ...writes(path, "organization"),
        async list(input) {
          if (
            input.query.organizationId !== id ||
            input.query.configId !== "organization"
          )
            throw new FixtureKeyError(403)
          const apiKeys = await windowOfRows(
            path,
            input,
            Schema.decodeUnknownSync(ScopedPage)
          )
          return { data: { apiKeys }, error: null }
        }
      }
    }
    const { OrganizationApiKeys } = configureOrganizationApiKeys({
      client,
      options,
      organizationId: id,
      creatorRole: "owner",
      readAccess: (org) => (current && org === id ? access : null)
    })
    const slot = document.createElement("div")
    root.append(slot)
    const clear = () => {
      current = false
      slot.replaceChildren()
    }
    const page = window
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) page.location.reload()
    }
    page.addEventListener("pagehide", clear)
    page.addEventListener("pageshow", resume)
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        current = false
        page.removeEventListener("pagehide", clear)
        page.removeEventListener("pageshow", resume)
        slot.remove()
      })
    )
    yield* BrowserHost.mountEffect(
      OrganizationApiKeys,
      { organizationId: id, organizationSlug },
      slot,
      { head: false }
    )
  })
}
