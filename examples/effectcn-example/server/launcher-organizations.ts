import { AsyncLocalStorage } from "node:async_hooks"
import { APIError } from "better-auth/api"
import { Clock, Effect, Schema } from "effect"
import { resolveOrganizationRoutes } from "../src/organization-route-config.ts"
import { readRecoveryBody } from "./fixture-password-recovery.ts"
import { organizationKeyScope } from "./organization-api-key-settings.ts"
import {
  createFixtureOrganizationCancelInvitation,
  createInvitationDecisionQueue,
  isOrganizationCancelInvitationPath
} from "./organization-cancel-invitation.ts"
import { resolveOrganizationCreationPolicy } from "./organization-creation-policy.ts"
import { assignableStaticInvitationRoles } from "./organization-invitation-roles.ts"
import {
  createFixtureOrganizationLifecycle,
  isOrganizationLifecycleApiPath
} from "./organization-lifecycle.ts"
import {
  createFixtureOrganizationMemberRemoval,
  isOrganizationMemberRemovalPath
} from "./organization-member-removal.ts"
import {
  createFixtureOrganizationMemberRoleUpdate,
  isOrganizationMemberRoleUpdatePath
} from "./organization-member-role-update.ts"
import {
  createFixtureOrganizationPeople,
  isOrganizationPeopleApiPath
} from "./organization-people.ts"
import {
  createFixtureOrganizationProfile,
  isOrganizationProfileApiPath
} from "./organization-profile.ts"
import {
  createFixtureOrganizationRecipientInvitations,
  isOrganizationRecipientInvitationsPath
} from "./organization-recipient-invitations.ts"
import {
  canResendOrganizationInvitation,
  isOrganizationResendInvitationPath
} from "./organization-resend-invitation.ts"
import {
  createFixtureOrganizationSettings,
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"
import {
  createFixtureOrganizationSlugCheck,
  organizationSlugCheckPath
} from "./organization-slug-check.ts"
import {
  handleFixturePersonalApiKeys,
  hasPersonalApiKeyMethods
} from "./security-personal-keys.ts"

type Dispatch = (request: Request) => Promise<Response>

type People = Parameters<typeof createFixtureOrganizationPeople>[0]["provider"]
type Invitation = Awaited<ReturnType<People["createInvitation"]>>

// Keep the handlers' budgets and decision queues shared, but never share cookies between requests.
const context = new AsyncLocalStorage<{
  origin: string
  dispatch: Dispatch
  cookies: string[]
  invitations: readonly Invitation[]
  actorRole: string
}>()

function current() {
  const scope = context.getStore()
  if (!scope) {
    throw new Error("Missing organization request")
  }
  return scope
}

type Input = {
  readonly headers: Headers
  readonly query?: object
  readonly body?: object
}

const failureStatuses = new Map<
  number,
  NonNullable<ConstructorParameters<typeof APIError>[0]>
>([
  [400, "BAD_REQUEST"],
  [401, "UNAUTHORIZED"],
  [403, "FORBIDDEN"],
  [404, "NOT_FOUND"],
  [409, "CONFLICT"],
  [429, "TOO_MANY_REQUESTS"]
])

function invoke<T>(endpoint: string, input: Input): Promise<T>
async function invoke(
  endpoint: string,
  { headers, query, body }: Input
): Promise<unknown> {
  const { origin, dispatch, cookies } = current()
  const url = new URL(`/api/auth/${endpoint}`, origin)
  for (const [key, value] of Object.entries(query ?? {}))
    url.searchParams.set(key, String(value))
  const response = await dispatch(
    new Request(url, {
      headers: {
        cookie: headers.get("cookie") ?? "",
        origin,
        "content-type": "application/json"
      },
      ...(body && { method: "POST", body: JSON.stringify(body) })
    })
  )
  cookies.push(...response.headers.getSetCookie())
  if (!response.ok) {
    const value: unknown = await response.json()
    const code =
      value &&
      typeof value === "object" &&
      "code" in value &&
      typeof value.code === "string"
        ? value.code
        : "UNAVAILABLE"
    const status = failureStatuses.get(response.status) ?? "SERVICE_UNAVAILABLE"
    throw new APIError(status, { code, message: code })
  }

  // Server-side plugin methods return dates, whereas the public handler serializes them.
  const result: unknown = JSON.parse(
    await response.text(),
    (key, value: unknown) =>
      typeof value === "string" &&
      ["createdAt", "expiresAt", "lastRequest"].includes(key)
        ? new Date(value)
        : value
  )
  if (typeof result !== "object") {
    throw new TypeError("Invalid organization response")
  }
  return result
}

function orgEndpoint(endpoint: string) {
  return <T>(input: Input) => invoke<T>(`organization/${endpoint}`, input)
}

const readSession = (headers: Headers) =>
  invoke<{
    user: { id: string; name: string; email: string; emailVerified: boolean }
    session: { userId: string; activeOrganizationId?: string | null }
  } | null>("get-session", { headers })

const decideInvitation = createInvitationDecisionQueue()
const serializeMembershipWrite = createInvitationDecisionQueue()
const listOrganizations = orgEndpoint("list")
const hasPermission = orgEndpoint("has-permission")
const getActiveMemberRole = orgEndpoint("get-active-member-role")
const listMembers = orgEndpoint("list-members")
const listInvitations = orgEndpoint("list-invitations")
const invite = orgEndpoint("invite-member")

const settings = createFixtureOrganizationSettings({
  routes: resolveOrganizationRoutes(),
  renderDocument: () =>
    Promise.reject(new Error("Launcher owns page rendering")),
  provider: {
    readSession,
    list: (headers) => listOrganizations({ headers }),
    create: (headers, body) => orgEndpoint("create")({ headers, body }),
    activate: (headers, organizationId) =>
      orgEndpoint("set-active")({ headers, body: { organizationId } })
  }
}).api

const checkSlug = createFixtureOrganizationSlugCheck({
  readSession,
  policy: resolveOrganizationCreationPolicy({}),
  countMemberships: async (headers) =>
    (await listOrganizations<unknown[]>({ headers })).length,
  checkSlug: (headers, slug) =>
    orgEndpoint("check-slug")({ headers, body: { slug } })
})

const profile = createFixtureOrganizationProfile({
  readSession,
  provider: {
    listOrganizations,
    hasPermission,
    updateOrganization: orgEndpoint("update")
  }
})

const lifecycle = createFixtureOrganizationLifecycle({
  readSession,
  disableOrganizationDeletion: false,
  provider: {
    listOrganizations,
    hasPermission,
    deleteOrganization: orgEndpoint("delete"),
    leaveOrganization: (input) =>
      serializeMembershipWrite(input.body.organizationId, () =>
        orgEndpoint("leave")(input)
      )
  }
})

const members = { hasPermission, getActiveMemberRole, listMembers }

const remove = createFixtureOrganizationMemberRemoval({
  readSession,
  serializeMembershipWrite,
  provider: { ...members, removeMember: orgEndpoint("remove-member") }
})

const roles = createFixtureOrganizationMemberRoleUpdate({
  readSession,
  serializeMembershipWrite,
  allowMultipleRoles: true,
  provider: { ...members, updateMemberRole: orgEndpoint("update-member-role") }
})

const cancel = createFixtureOrganizationCancelInvitation({
  readSession,
  decideInvitation,
  provider: {
    hasPermission,
    listInvitations,
    cancelInvitation: orgEndpoint("cancel-invitation")
  }
})

const listUserInvitations = orgEndpoint("list-user-invitations")

const recipients = createFixtureOrganizationRecipientInvitations({
  readSession,
  provider: {
    listUserInvitations,
    acceptInvitation: (input) =>
      decideInvitation(input.body.invitationId, () =>
        orgEndpoint("accept-invitation")(input)
      ),
    rejectInvitation: (input) =>
      decideInvitation(input.body.invitationId, async () => {
        // Rejection is not conditional in the provider. A queued cancellation may have won.
        const pending = await listUserInvitations<{ id: string }[]>({
          headers: input.headers
        })
        if (!pending.some((row) => row.id === input.body.invitationId)) {
          throw new APIError("BAD_REQUEST", {
            code: "INVITATION_NOT_FOUND",
            message: "INVITATION_NOT_FOUND"
          })
        }
        return orgEndpoint("reject-invitation")(input)
      })
  }
})

function resendable(invitation: Invitation, role: string) {
  return canResendOrganizationInvitation({
    canInvite: true,
    allowMultipleRoles: true,
    assignableRoles: assignableStaticInvitationRoles(role, true),
    invitation,
    now: Effect.runSync(Clock.currentTimeMillis)
  })
}

const people = createFixtureOrganizationPeople({
  readSession,
  organizationAllowMultipleRoles: true,
  provider: {
    ...members,
    createInvitation: invite,
    listInvitations: async (input) => {
      const rows = await listInvitations<Invitation[]>(input)
      current().invitations = rows
      return rows
    },
    getActiveMemberRole: async (input) => {
      const actor = await getActiveMemberRole<{ role: string }>(input)
      current().actorRole = actor.role
      return actor
    }
  },
  resendAvailability: (organizationId) => {
    const { invitations, actorRole } = current()
    return new Set(
      invitations
        .filter(
          (row) =>
            row.organizationId === organizationId && resendable(row, actorRole)
        )
        .map((row) => row.id)
    )
  }
})

type Checks = Parameters<typeof people>[1]

const isTarget = Schema.is(Schema.Struct({ invitationId: Schema.String }))

async function resend(
  request: Request,
  { exact, sameSite, sessionHeaders: headers }: Checks
) {
  const organizationId = new URL(request.url).pathname.split("/").at(-2)
  if (
    !exact ||
    request.method !== "POST" ||
    !organizationId ||
    !/^[\w-]{1,128}$/u.test(organizationId) ||
    new URL(request.url).pathname !==
      `${organizationSettingsApiPath}/people/${organizationId}/resend-invitation`
  ) {
    return organizationResponse(404, "NOT_FOUND")
  }
  if (!sameSite) {
    return organizationResponse(403, "FORBIDDEN")
  }
  if (!headers.has("cookie")) {
    return organizationResponse(401, "UNAUTHENTICATED")
  }
  if (
    request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
    "application/json"
  ) {
    return organizationResponse(400, "INVALID_INPUT")
  }
  const body = await readRecoveryBody(request, { strictUtf8: true })
  let target: unknown
  try {
    target = "text" in body ? JSON.parse(body.text) : undefined
  } catch {
    return organizationResponse(400, "INVALID_INPUT")
  }
  if (
    !isTarget(target) ||
    Object.keys(target).length !== 1 ||
    !/^[\w-]{1,128}$/u.test(target.invitationId)
  ) {
    return organizationResponse(400, "INVALID_INPUT")
  }
  const { invitationId } = target
  return decideInvitation(invitationId, async () => {
    const scope = { headers, query: { organizationId } }
    const permission = await hasPermission<{ success: unknown }>({
      headers,
      body: { organizationId, permissions: { invitation: ["create"] } }
    })
    if (permission.success !== true) {
      return organizationResponse(403, "FORBIDDEN")
    }
    const rows = await listInvitations<Invitation[]>(scope)
    const row = rows.find(
      (value) =>
        value.id === invitationId && value.organizationId === organizationId
    )
    if (!row) {
      return organizationResponse(404, "NOT_FOUND")
    }
    const actor = await getActiveMemberRole<{ role: string }>(scope)
    if (!resendable(row, actor.role)) {
      return organizationResponse(409, "INVITATION_UNAVAILABLE")
    }
    const renewed = await invite<Invitation>({
      headers,
      body: {
        organizationId,
        email: row.email,
        role: row.role.split(","),
        resend: true
      }
    })
    if (
      renewed.id !== invitationId ||
      renewed.organizationId !== organizationId ||
      renewed.role !== row.role
    ) {
      return organizationResponse(409, "INVITATION_UNAVAILABLE")
    }
    return Response.json(
      {
        action: "resend",
        organizationId,
        invitationId,
        delivery: "not-confirmed"
      },
      { headers: privateOrganizationHeaders }
    )
  })
}

const routes = [
  [(path: string) => path === organizationSettingsApiPath, settings],
  [(path: string) => path === organizationSlugCheckPath, checkSlug],
  [isOrganizationProfileApiPath, profile],
  [isOrganizationLifecycleApiPath, lifecycle],
  [isOrganizationRecipientInvitationsPath, recipients],
  [isOrganizationCancelInvitationPath, cancel],
  [isOrganizationResendInvitationPath, resend],
  [isOrganizationMemberRemovalPath, remove],
  [isOrganizationMemberRoleUpdatePath, roles],
  [isOrganizationPeopleApiPath, people]
] as const

export async function launcherOrganizations(
  request: Request,
  dispatch: Dispatch
): Promise<Response | undefined> {
  const { pathname, origin, search } = new URL(request.url)
  const handler = routes.find(([matches]) => matches(pathname))?.[1]
  const organization = organizationKeyScope(pathname, {
    hasPermission,
    getActiveMemberRole,
    getApiKey: (input) => invoke("api-key/get", input)
  })
  if (!handler && !organization) {
    return undefined
  }

  const sessionHeaders = new Headers()
  const cookie = request.headers.get("cookie")
  if (cookie) sessionHeaders.set("cookie", cookie)
  const cookies: string[] = []
  const checks = {
    sessionHeaders,
    sameSite:
      !["cross-site", "same-site"].includes(
        request.headers.get("sec-fetch-site") ?? ""
      ) && (request.headers.get("origin") ?? origin) === origin,
    exact: !search || (handler === people && request.method === "GET")
  }
  try {
    const response = await context.run(
      { origin, dispatch, cookies, invitations: [], actorRole: "" },
      async () => {
        if (handler) {
          return handler(request, checks)
        }
        if (!organization) {
          return undefined
        }
        const auth = {
          listApiKeys: (input: Input) => invoke("api-key/list", input),
          createApiKey: (input: Input) => invoke("api-key/create", input),
          updateApiKey: (input: Input) => invoke("api-key/update", input),
          deleteApiKey: (input: Input) => invoke("api-key/delete", input)
        }
        if (!hasPersonalApiKeyMethods(auth)) {
          return organizationResponse(503, "UNAVAILABLE")
        }
        return handleFixturePersonalApiKeys(request, {
          organization,
          authOrigin: origin,
          requestOrigin: origin,
          target: pathname + search,
          readSession,
          auth
        })
      }
    )
    for (const value of cookies) response?.headers.append("set-cookie", value)
    return response
  } catch (cause) {
    if (cause instanceof APIError && cause.statusCode === 401) {
      return organizationResponse(401, "UNAUTHENTICATED")
    }
    if (cause instanceof APIError && cause.statusCode === 403) {
      return organizationResponse(403, "FORBIDDEN")
    }
    return organizationResponse(503, "UNAVAILABLE")
  }
}
