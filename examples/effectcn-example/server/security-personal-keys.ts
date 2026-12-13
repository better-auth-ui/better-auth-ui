import { apiKey, type ApiKey } from "@better-auth/api-key"
import type { betterAuth } from "better-auth"
import { APIError } from "better-auth/api"
import { Schema } from "effect"
import {
  KeyExpiration,
  KeySort,
  personalApiKeyNameLimit,
  personalApiKeyPageSize,
  personalApiKeysPath
} from "../src/components/auth/personal-api-keys/contract.ts"

import type { organizationKeyScope } from "./organization-api-key-settings.ts"

export { personalApiKeysPath }

const configId = "default"
export const personalApiKeyPlugin = (): ReturnType<typeof apiKey> =>
  apiKey([
    {
      configId,
      references: "user",
      storage: "database",
      maximumNameLength: personalApiKeyNameLimit,
      keyExpiration: { minExpiresIn: 30, maxExpiresIn: 90 },
      startingCharactersConfig: { shouldStore: true, charactersLength: 6 }
    },
    {
      configId: "organization",
      references: "organization",
      storage: "database",
      maximumNameLength: personalApiKeyNameLimit,
      keyExpiration: { minExpiresIn: 30, maxExpiresIn: 90 },
      startingCharactersConfig: { shouldStore: true, charactersLength: 6 }
    }
  ])

// The provider is only called server-side; the wrapper owns the public surface.
export const personalApiKeyDisabledPaths = [
  "/api-key/create",
  "/api-key/delete",
  "/api-key/get",
  "/api-key/list",
  "/api-key/update"
] as const

type PersonalAuth = ReturnType<
  typeof betterAuth<{ plugins: [ReturnType<typeof personalApiKeyPlugin>] }>
>["api"]
type Dispatch = {
  readonly organization?: NonNullable<ReturnType<typeof organizationKeyScope>>
  readonly requestOrigin: string
  readonly authOrigin: string
  readonly target: string | undefined
  readonly auth: Pick<
    PersonalAuth,
    "listApiKeys" | "createApiKey" | "updateApiKey" | "deleteApiKey"
  >
  readonly readSession: (headers: Headers) => Promise<{
    readonly user: {
      readonly id: string
      readonly isAnonymous?: boolean | null
    }
    readonly session: { readonly userId: string }
  } | null>
}

function json(body: object, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff"
    }
  })
}

function denied(status: number) {
  return json({ confirmed: false }, status)
}

function projectKey(row: Omit<ApiKey, "key">, organizationScoped: boolean) {
  const {
    id,
    name,
    start,
    createdAt,
    expiresAt,
    enabled,
    requestCount,
    remaining,
    lastRequest
  } = row
  return {
    ...(organizationScoped && {
      referenceId: row.referenceId,
      configId: row.configId
    }),
    id,
    name: name ?? null,
    mask: `${start?.slice(0, 6) ?? ""}${"*".repeat(16)}`,
    createdAt: createdAt.toISOString(),
    expiresAt: expiresAt?.toISOString() ?? null,
    enabled,
    requestCount,
    remaining: remaining ?? null,
    lastRequest: lastRequest?.toISOString() ?? null
  }
}

const isSort = Schema.is(KeySort)
const isExpiration = Schema.is(KeyExpiration)

function listOptions(search: URLSearchParams) {
  const sort = search.get("sort") ?? "createdAt:desc"
  const page = search.get("page") ?? "0"
  if (!isSort(sort) || !/^(?:0|[1-9]\d{0,5})$/u.test(page)) return undefined
  if (
    [...search.keys()].some((key) => key !== "sort" && key !== "page") ||
    search.getAll("sort").length > 1 ||
    search.getAll("page").length > 1
  )
    return undefined
  return {
    configId,
    sortBy: sort.startsWith("name:") ? "name" : "createdAt",
    sortDirection: sort.endsWith(":asc") ? ("asc" as const) : ("desc" as const),
    limit: personalApiKeyPageSize + 1,
    offset: Number(page) * personalApiKeyPageSize
  }
}

async function readBody(request: Request): Promise<unknown> {
  const contentType = request.headers
    .get("Content-Type")
    ?.split(";", 1)[0]
    ?.trim()
    .toLowerCase()
  if (contentType !== "application/json" || !request.body) return undefined
  const reader = request.body.getReader()
  const deadline = AbortSignal.any([request.signal, AbortSignal.timeout(2000)])
  const cancel = () => {
    void reader.cancel().catch(() => undefined)
  }
  deadline.addEventListener("abort", cancel, { once: true })
  const bytes = new Uint8Array(1024)
  let length = 0
  try {
    for (;;) {
      deadline.throwIfAborted()
      const part = await reader.read()
      deadline.throwIfAborted()
      if (part.done)
        return JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(
            bytes.subarray(0, length)
          )
        )
      if (length + part.value.length > bytes.length) return undefined
      bytes.set(part.value, length)
      length += part.value.length
    }
  } catch {
    return undefined
  } finally {
    deadline.removeEventListener("abort", cancel)
    cancel()
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function only(value: Record<string, unknown>, fields: readonly string[]) {
  return Object.keys(value).every((field) => fields.includes(field))
}

function keyId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9_-]{1,128}$/iu.test(value)
}

/** Optional fixture plugins are resolved at runtime; never dispatch without their server methods. */
export function hasPersonalApiKeyMethods(api: object): api is Dispatch["auth"] {
  return (
    "listApiKeys" in api &&
    typeof api.listApiKeys === "function" &&
    "createApiKey" in api &&
    typeof api.createApiKey === "function" &&
    "updateApiKey" in api &&
    typeof api.updateApiKey === "function" &&
    "deleteApiKey" in api &&
    typeof api.deleteApiKey === "function"
  )
}

export async function handleFixturePersonalApiKeys(
  request: Request,
  {
    requestOrigin,
    authOrigin,
    target,
    auth,
    readSession,
    organization
  }: Dispatch
) {
  const url = new URL(request.url)
  const isList = request.method === "GET"
  if (
    !/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/u.test(authOrigin) ||
    !/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/u.test(requestOrigin) ||
    url.pathname !== (organization?.path ?? personalApiKeysPath) ||
    target !== `${url.pathname}${url.search}` ||
    url.href !== `${url.origin}${target}` ||
    (!isList && (request.method !== "POST" || url.search))
  )
    return denied(404)

  const origin = request.headers.get("Origin")
  const site = request.headers.get("Sec-Fetch-Site")
  if (
    url.origin !== requestOrigin ||
    (origin !== null && origin !== authOrigin) ||
    (!isList && origin !== authOrigin) ||
    site === "same-site" ||
    site === "cross-site"
  )
    return denied(403)

  // Only a cookie session can manage keys; never forward API key or authorization headers.
  const cookie = request.headers.get("Cookie")
  if (!cookie) return denied(401)
  const headers = new Headers({ Cookie: cookie })
  try {
    const session = await readSession(headers)
    if (
      !session ||
      session.user.isAnonymous ||
      session.user.id !== session.session.userId
    )
      return denied(401)

    const access = await organization?.access(headers)
    if (organization && !access?.read) return denied(403)
    if (organization?.accessOnly)
      return isList && !url.search && access ? json(access) : denied(404)
    const scoped = organization
      ? { configId: "organization", organizationId: organization.id }
      : { configId }
    if (isList) {
      const query = listOptions(url.searchParams)
      if (!query) return denied(400)
      const { apiKeys } = await auth.listApiKeys({
        headers,
        query: { ...query, ...scoped }
      })
      if (
        organization &&
        apiKeys.some(
          (row) =>
            row.referenceId !== organization.id ||
            row.configId !== scoped.configId
        )
      )
        return denied(503)
      return json({
        rows: apiKeys
          .slice(0, personalApiKeyPageSize)
          .map((row) => projectKey(row, organization !== undefined)),
        hasNext: apiKeys.length > personalApiKeyPageSize
      })
    }

    const input = await readBody(request)
    if (!isRecord(input)) return denied(400)
    const { action, expiration, id, name: rawName } = input
    const name = typeof rawName === "string" ? rawName.trim() : undefined
    if (name !== undefined && name.length > personalApiKeyNameLimit)
      return denied(400)
    switch (action) {
      case "create": {
        if (access && !access.create) return denied(403)
        if (
          !only(input, ["action", "name", "expiration"]) ||
          ("name" in input && name === undefined) ||
          !isExpiration(expiration)
        )
          return denied(400)
        const { key } = await auth.createApiKey({
          headers,
          body: {
            ...scoped,
            ...(name && { name }),
            ...(expiration !== "never" && {
              expiresIn: Number(expiration) * 86_400
            })
          }
        })
        return json({ key }, 201)
      }
      case "rename": {
        if (!only(input, ["action", "id", "name"]) || !keyId(id) || !name)
          return denied(400)
        if (
          organization &&
          (!access?.update || !(await organization.contains(headers, id)))
        )
          return denied(403)
        const result = await auth.updateApiKey({
          headers,
          body: { configId: scoped.configId, keyId: id, name }
        })
        return result.id === id && result.name === name
          ? json({ confirmed: true })
          : denied(503)
      }
      case "delete": {
        if (!only(input, ["action", "id"]) || !keyId(id)) return denied(400)
        if (
          organization &&
          (!access?.delete || !(await organization.contains(headers, id)))
        )
          return denied(403)
        const result = await auth.deleteApiKey({
          headers,
          body: { configId: scoped.configId, keyId: id }
        })
        return result.success ? json({ confirmed: true }) : denied(503)
      }
      default: {
        return denied(400)
      }
    }
  } catch (cause) {
    // Never serialize, log, or propagate a provider exception from key operations.
    if (
      cause instanceof APIError &&
      ((organization && cause.statusCode === 403) ||
        cause.statusCode === 404 ||
        cause.statusCode === 401 ||
        cause.statusCode === 400)
    )
      return denied(cause.statusCode)
    return denied(503)
  }
}
