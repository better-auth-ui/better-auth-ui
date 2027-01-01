import { UiSchema } from "effect/ui"
import { Array, Data, pipe, Redacted, Schema } from "effect"
import type { OrganizationAuthClient } from "@better-auth-ui/core/plugins/organization"
import {
  deleteSsoProviderOptions,
  registerSsoProviderOptions,
  requestSsoDomainVerificationOptions,
  ssoProvidersOptions,
  updateSsoProviderOptions,
  verifySsoDomainOptions,
  type SsoAuthClient
} from "@better-auth-ui/core/plugins/sso"
import { QueryClient } from "@tanstack/query-core"

const provider = { providerId: Schema.String }
const edit = { ...provider, domain: Schema.String }

export const ProviderAction = UiSchema.TaggedEnum({
  List: {},
  Register: {
    ...edit,
    issuer: Schema.String,
    clientId: Schema.String,
    clientSecret: Schema.Redacted(Schema.String)
  },
  Update: edit,
  Delete: provider,
  Request: provider,
  Verify: provider
})

export const ProviderRow = Schema.Struct({ ...edit, verified: Schema.Boolean })

export type ManagementClient = SsoAuthClient & {
  readonly organization: Pick<
    OrganizationAuthClient["organization"],
    "getActiveMember"
  >
}

export type ManagementOptions = {
  readonly scope: { readonly userId: string; readonly organizationId: string }
  readonly onDnsRecord: (record: {
    readonly providerId: string
    readonly value: Redacted.Redacted
  }) => void
}

export class AccessDenied extends Data.TaggedError("AccessDenied") {}

const hasRecord = Schema.is(
  Schema.Struct({ domainVerificationToken: Schema.NonEmptyString })
)

export async function manageSso(
  client: ManagementClient,
  {
    scope,
    action,
    signal,
    onDnsRecord
  }: ManagementOptions & {
    readonly action: typeof ProviderAction.Type
    readonly signal: AbortSignal
  }
) {
  const { userId, organizationId } = scope
  const fetchOptions = { signal, cache: "no-store", redirect: "error" } as const
  const checkAccess = async () => {
    const member = await client.organization.getActiveMember({
      fetchOptions: { ...fetchOptions, throw: true }
    })
    if (
      !userId ||
      !organizationId ||
      member.userId !== userId ||
      member.organizationId !== organizationId ||
      !member.role
        .split(",")
        .some((role) => role === "admin" || role === "owner")
    )
      throw new AccessDenied()
    signal.throwIfAborted()
  }
  const query = new QueryClient()
  const list = async () => {
    const options = ssoProvidersOptions(client, userId)
    const { providers } = await query.fetchQuery({
      ...options,
      gcTime: 0,
      retry: false,
      queryKey: [...options.queryKey, organizationId]
    })
    await checkAccess()
    return pipe(
      providers,
      Array.filter((p) => p.organizationId === organizationId),
      Array.map(({ providerId, domain, domainVerified }) => ({
        providerId,
        domain,
        verified: domainVerified
      }))
    )
  }
  await checkAccess()
  if (
    !ProviderAction.is("List")(action) &&
    !ProviderAction.is("Register")(action)
  ) {
    const rows = await list()
    if (!rows.some((row) => row.providerId === action.providerId))
      throw new AccessDenied()
  }
  const context = { client: query, meta: undefined }
  await ProviderAction.match(action, {
    List: () => undefined,
    Register: async ({
      providerId,
      domain,
      issuer,
      clientId,
      clientSecret
    }) => {
      const { mutationFn } = registerSsoProviderOptions(client, userId)
      if (!mutationFn) throw new AccessDenied()
      await mutationFn(
        {
          providerId,
          domain,
          issuer,
          organizationId,
          oidcConfig: {
            clientId,
            clientSecret: Redacted.value(clientSecret),
            pkce: true
          },
          fetchOptions
        },
        context
      )
    },
    Update: ({ providerId, domain }) =>
      updateSsoProviderOptions(client, userId).mutationFn({
        providerId,
        domain,
        fetchOptions
      }),
    Delete: ({ providerId }) =>
      deleteSsoProviderOptions(client, userId).mutationFn({
        providerId,
        fetchOptions
      }),
    Request: async ({ providerId }) => {
      const { mutationFn } = requestSsoDomainVerificationOptions(client, userId)
      const record: unknown = await mutationFn?.(
        { providerId, fetchOptions },
        context
      )
      if (!hasRecord(record)) throw new Error("Missing DNS record")
      await checkAccess()
      onDnsRecord({
        providerId,
        value: Redacted.make(record.domainVerificationToken)
      })
    },
    Verify: async ({ providerId }) => {
      const { mutationFn } = verifySsoDomainOptions(client, userId)
      if (!mutationFn) throw new AccessDenied()
      await mutationFn({ providerId, fetchOptions }, context)
    }
  })
  return list()
}
