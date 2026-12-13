import type { apiKeyPlugin } from "@better-auth-ui/core/plugins/api-key"
import { hasMemberRole } from "@better-auth-ui/core/plugins/organization"
import {
  makePersonalApiKeyClientAdapter,
  PersonalKeyReadDenied,
  type PersonalApiKeyClient,
  type PersonalApiKeyAdapter
} from "../personal-api-keys/client"

type Actions = Record<"read" | "create" | "update" | "delete", boolean>
export type OrganizationKeyAccess = Actions & {
  organizationId: string
  role: string
}
type Api = PersonalApiKeyClient["apiKey"]
type List = Parameters<Api["list"]>[0]
type Row = NonNullable<
  Awaited<ReturnType<Api["list"]>>["data"]
>["apiKeys"][number]
type ScopedApi = Omit<Api, "create" | "list"> & {
  list: (input: List & { query: { organizationId: string } }) => Promise<{
    data: {
      apiKeys: (Row & { referenceId: string; configId: string })[]
    } | null
    error: unknown
  }>
  create: (
    input: Parameters<Api["create"]>[0] & { organizationId: string }
  ) => ReturnType<Api["create"]>
}
export type OrganizationKeySettings = {
  client: { apiKey: ScopedApi }
  options: ReturnType<typeof apiKeyPlugin> | undefined
  organizationId: string
  configId?: string
  creatorRole: string
  /** Legacy null fails closed; use "pending" for an unresolved permission query. */
  readAccess: (
    organizationId: string
  ) => OrganizationKeyAccess | "pending" | null
}
export function organizationKeyConfigurations(
  options: OrganizationKeySettings["options"]
) {
  if (!options?.organization) return []
  const choices = options.configurations.filter((c) => c.organization === true)
  return choices.length > 0
    ? choices
    : [
        {
          id: "organization",
          label: options.localization.apiKeys,
          organization: true
        }
      ]
}
export function makeOrganizationKeyScope({
  client: { apiKey },
  options,
  organizationId,
  configId,
  creatorRole,
  readAccess
}: OrganizationKeySettings) {
  const choices = organizationKeyConfigurations(options)
  const selected = configId ?? choices[0]?.id
  if (
    !options ||
    !organizationId.trim() ||
    !selected ||
    !choices.some((c) => c.id === selected)
  )
    return null
  let revoked = false
  function invalidate(error: unknown) {
    if (
      typeof error === "object" &&
      error !== null &&
      "status" in error &&
      (error.status === 401 || error.status === 403)
    )
      revoked = true
  }

  async function checked<T extends { error: unknown }>(request: Promise<T>) {
    try {
      const result = await request
      invalidate(result.error)
      return result
    } catch (error) {
      invalidate(error)
      throw error
    }
  }
  const accessState = () => {
    if (revoked) return null
    const snapshot = readAccess(organizationId)
    if (snapshot === "pending") return snapshot
    if (
      !snapshot ||
      snapshot.organizationId !== organizationId ||
      !snapshot.role.trim()
    )
      return null
    const creator = hasMemberRole(snapshot.role, creatorRole)
    if (!creator && !snapshot.read) return null
    return {
      read: true,
      create: creator || snapshot.create,
      update: creator || snapshot.update,
      delete: creator || snapshot.delete
    }
  }
  const permissions = () => {
    const state = accessState()
    return state === "pending" ? null : state
  }
  const projected = makePersonalApiKeyClientAdapter(
    {
      apiKey: {
        list: async ({ query, ...rest }) => {
          const result = await checked(
            apiKey.list({
              ...rest,
              query: { ...query, configId: selected, organizationId }
            })
          )
          return {
            error: result.error,
            data: result.data && {
              apiKeys: result.data.apiKeys.filter(
                (row) =>
                  row.referenceId === organizationId &&
                  row.configId === selected
              )
            }
          }
        },
        create: (input) =>
          checked(
            apiKey.create({ ...input, configId: selected, organizationId })
          ),
        update: (input) =>
          checked(apiKey.update({ ...input, configId: selected })),
        delete: (input) =>
          checked(apiKey.delete({ ...input, configId: selected }))
      }
    },
    options
  )
  let listed = new Set<string>()
  let revision = 0
  const allowed = (action: keyof Actions, signal: AbortSignal) =>
    !signal.aborted && permissions()?.[action] === true
  const adapter: PersonalApiKeyAdapter = {
    options,
    async list(page, sort, signal) {
      const version = ++revision
      listed.clear()
      if (!allowed("read", signal))
        throw new PersonalKeyReadDenied("Access unavailable")
      const result = await projected.list(page, sort, signal)
      if (version !== revision || !allowed("read", signal))
        throw new PersonalKeyReadDenied("Access unavailable")
      listed = new Set(result.rows.map((row) => row.id))
      return result
    },
    async issue(name, expiration, signal, reveal) {
      if (!allowed("create", signal)) return "failed"
      return projected.issue(name, expiration, signal, (value) => {
        if (!allowed("create", signal))
          throw new PersonalKeyReadDenied("Access unavailable")
        reveal(value)
      })
    },
    async rename(id, name, signal) {
      return (
        listed.has(id) &&
        allowed("update", signal) &&
        (await projected.rename(id, name, signal)) &&
        allowed("update", signal)
      )
    },
    async remove(id, signal) {
      return (
        listed.has(id) &&
        allowed("delete", signal) &&
        (await projected.remove(id, signal)) &&
        allowed("delete", signal)
      )
    }
  }
  return { ...adapter, permissions, accessState }
}
