import {
  apiKeyExpirationDaysToSeconds,
  apiKeyPlugin as coreApiKeyPlugin,
  type ApiKeyPluginOptions
} from "@better-auth-ui/core/plugins/api-key"
import type { KeyPage, KeySort } from "./contract"
import { personalApiKeyNameLimit } from "./contract"

export const apiKeyPlugin = Object.assign(
  (options: ApiKeyPluginOptions = {}) => coreApiKeyPlugin(options),
  { id: coreApiKeyPlugin.id }
)

export type PersonalOptionsResolved = ReturnType<typeof apiKeyPlugin>

type Result<A> = Promise<{ data: A | null; error: unknown }>
type Fetch = { fetchOptions: { signal: AbortSignal } }
type Personal = Fetch & { configId: string }
type DateValue = Date | string

type Metadata = {
  configId?: string
  id: string
  name?: string | null
  start?: string | null
  createdAt: DateValue
  expiresAt?: DateValue | null
  enabled: boolean
  requestCount: number
  remaining?: number | null
  lastRequest?: DateValue | null
}

export type PersonalApiKeyClient = {
  apiKey: {
    list: (
      input: Fetch & {
        query: {
          configId: string
          offset: number
          limit: number
          sortBy: "name" | "createdAt"
          sortDirection: "asc" | "desc"
        }
      }
    ) => Result<{ apiKeys: Metadata[] }>
    create: (
      input: Personal & { name?: string; expiresIn?: number }
    ) => Result<{
      key: string
    }>
    update: (input: Personal & { keyId: string; name: string }) => Result<{
      id: string
      name?: string | null
    }>
    delete: (
      input: Personal & { keyId: string }
    ) => Result<{ success: boolean }>
  }
}

export type IssuanceResult = "created" | "failed" | "signed-out"

function signedOut(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    error.status === 401
  )
}

class PersonalKeyReadDeniedError extends Error {
  override name = "PersonalKeyReadDeniedError"
}

export { PersonalKeyReadDeniedError as PersonalKeyReadDenied }

const isAborted = (signal: AbortSignal) => signal.aborted

function dateString(value: DateValue) {
  return new Date(value).toISOString()
}

function maskedRow(row: Metadata) {
  return {
    id: row.id,
    name: row.name ?? null,
    mask: `${row.start?.slice(0, 6) ?? ""}${"*".repeat(16)}`,
    createdAt: dateString(row.createdAt),
    expiresAt: row.expiresAt ? dateString(row.expiresAt) : null,
    enabled: row.enabled,
    requestCount: row.requestCount,
    remaining: row.remaining ?? null,
    lastRequest: row.lastRequest ? dateString(row.lastRequest) : null
  }
}

async function sanitized<A>(request: () => Result<A>) {
  try {
    const { data, error } = await request()
    if (error || !data) throw error
    return data
  } catch (error) {
    if (signedOut(error)) throw new PersonalKeyReadDeniedError()
    // Never retain a provider exception: it may contain the raw response.
  }
  throw new Error("Personal API key operation failed")
}

const personal = (signal: AbortSignal, configId: string) => ({
  configId,
  fetchOptions: { signal }
})

export function makePersonalApiKeyClientAdapter(
  { apiKey }: PersonalApiKeyClient,
  options: PersonalOptionsResolved
) {
  const configurations = options.configurations.filter(
    (choice) => !choice.organization
  )
  const initial = configurations[0]?.id ?? "default"
  const valid = (id: string) =>
    configurations.length > 0
      ? configurations.some((choice) => choice.id === id)
      : id === "default"
  return {
    options,
    configurations,
    async list(
      page: number,
      sort: typeof KeySort.Type,
      signal: AbortSignal,
      selected?: string
    ): Promise<typeof KeyPage.Type> {
      const configId = selected ?? initial
      if (!valid(configId)) throw new PersonalKeyReadDeniedError()
      const { pageSize } = options
      const { apiKeys } = await sanitized(() =>
        apiKey.list({
          query: {
            configId,
            limit: pageSize + 1,
            offset: page * pageSize,
            sortBy: sort.startsWith("name:") ? "name" : "createdAt",
            sortDirection: sort.endsWith(":asc") ? "asc" : "desc"
          },
          fetchOptions: { signal }
        })
      )
      return {
        rows: apiKeys
          .slice(0, pageSize)
          .filter((row) => selected === undefined || row.configId === selected)
          .map((row) => maskedRow(row)),
        hasNext: apiKeys.length > pageSize
      }
    },
    async rename(
      id: string,
      name: string,
      signal: AbortSignal,
      configId = initial
    ) {
      if (!valid(configId)) return false
      const updated = await sanitized(() =>
        apiKey.update({ ...personal(signal, configId), keyId: id, name })
      )
      return updated.id === id && updated.name === name
    },
    async remove(id: string, signal: AbortSignal, configId = initial) {
      if (!valid(configId)) return false
      const deleted = await sanitized(() =>
        apiKey.delete({ ...personal(signal, configId), keyId: id })
      )
      return deleted.success
    },
    async issue(
      name: string,
      expiration: FormDataEntryValue | null,
      signal: AbortSignal,
      reveal: (value: string) => void,
      configId = initial
    ): Promise<IssuanceResult> {
      const policy = options.keyExpiration
      const days =
        policy &&
        policy.intervals.find((interval) => String(interval) === expiration)
      const validExpiration = policy
        ? days || (policy.allowNever && expiration === "never")
        : expiration === null
      if (
        !valid(configId) ||
        !validExpiration ||
        signal.aborted ||
        name.trim().length > personalApiKeyNameLimit
      )
        return "failed"
      try {
        const { key } = await sanitized(() =>
          apiKey.create({
            ...personal(signal, configId),
            ...(name.trim() && { name: name.trim() }),
            ...(days && { expiresIn: apiKeyExpirationDaysToSeconds(days) })
          })
        )
        if (isAborted(signal) || typeof key !== "string" || !key)
          return "failed"
        reveal(key)
        return "created"
      } catch (error) {
        return error instanceof PersonalKeyReadDeniedError
          ? "signed-out"
          : "failed"
      }
    }
  }
}

type ClientAdapter = ReturnType<typeof makePersonalApiKeyClientAdapter>
export type PersonalApiKeyAdapter = Omit<ClientAdapter, "configurations"> &
  Partial<Pick<ClientAdapter, "configurations">>
