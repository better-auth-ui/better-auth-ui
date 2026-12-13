import { APIError } from "better-auth/api"
import { readRecoveryBody } from "./fixture-password-recovery.ts"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders
} from "./organization-settings.ts"

const lifecyclePath = `${organizationSettingsApiPath}/lifecycle`

export const isOrganizationLifecycleApiPath = (path: string) =>
  path === lifecyclePath || path.startsWith(`${lifecyclePath}/`)

type Target = {
  readonly headers: Headers
  readonly body: { readonly organizationId: string }
}

type LifecycleMethods = {
  readonly listOrganizations: (input: {
    readonly headers: Headers
  }) => Promise<readonly { readonly id: string }[]>
  readonly hasPermission: (input: {
    readonly headers: Headers
    readonly body: Target["body"] & {
      readonly permissions: { readonly organization: ["delete"] }
    }
  }) => Promise<{ readonly success: boolean }>
  readonly deleteOrganization: (input: Target) => Promise<{
    readonly id: string
  } | null>
  readonly leaveOrganization: (input: Target) => Promise<{
    readonly organizationId: string
    readonly userId: string
  } | null>
}

type ReadSession = (headers: Headers) => Promise<{
  readonly session: { readonly userId: string }
  readonly user: { readonly id: string }
} | null>

export function hasOrganizationLifecycleMethods(
  api: object
): api is LifecycleMethods {
  return (
    "listOrganizations" in api &&
    typeof api.listOrganizations === "function" &&
    "hasPermission" in api &&
    typeof api.hasPermission === "function" &&
    "deleteOrganization" in api &&
    typeof api.deleteOrganization === "function" &&
    "leaveOrganization" in api &&
    typeof api.leaveOrganization === "function"
  )
}

async function hasEmptyJsonBody(request: Request) {
  const contentType = request.headers.get("Content-Type")
  if (
    contentType?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json"
  )
    return false
  const result = await readRecoveryBody(request, { strictUtf8: true })
  if (!("text" in result)) return false
  try {
    const body: unknown = JSON.parse(result.text)
    return (
      body !== null &&
      typeof body === "object" &&
      !Array.isArray(body) &&
      Object.keys(body).length === 0
    )
  } catch {
    return false
  }
}

function providerFailure(cause: unknown) {
  if (cause instanceof APIError) {
    const code = cause.body?.code
    if (
      code === "ORGANIZATION_NOT_FOUND" ||
      code === "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION" ||
      code === "MEMBER_NOT_FOUND"
    ) {
      return organizationResponse(404, "NOT_FOUND")
    }
    if (
      cause.status === "FORBIDDEN" ||
      code === "ORGANIZATION_DELETION_DISABLED" ||
      code === "YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER"
    ) {
      return organizationResponse(403, "FORBIDDEN")
    }
    if (cause.status === "UNAUTHORIZED")
      return organizationResponse(401, "UNAUTHENTICATED")
  }
  return organizationResponse(503, "UNAVAILABLE")
}

export function createFixtureOrganizationLifecycle({
  provider,
  readSession,
  disableOrganizationDeletion
}: {
  readonly provider: LifecycleMethods
  readonly readSession: ReadSession
  readonly disableOrganizationDeletion: boolean
}) {
  return async (
    request: Request,
    checks: {
      readonly exact: boolean
      readonly sameSite: boolean
      readonly sessionHeaders: Headers
    }
  ) => {
    const path = new URL(request.url).pathname
    const [organizationId, action, extra] = path
      .slice(lifecyclePath.length + 1)
      .split("/")
    if (
      !checks.exact ||
      !path.startsWith(`${lifecyclePath}/`) ||
      !organizationId ||
      organizationId.length > 128 ||
      /[^\w-]/u.test(organizationId) ||
      extra !== undefined ||
      (action === undefined
        ? request.method !== "GET"
        : request.method !== "POST" ||
          (action !== "leave" && action !== "delete"))
    ) {
      return organizationResponse(404, "NOT_FOUND")
    }
    if (!checks.sameSite) return organizationResponse(403, "FORBIDDEN")

    const headers = checks.sessionHeaders
    if (!headers.has("Cookie"))
      return organizationResponse(401, "UNAUTHENTICATED")
    try {
      const session = await readSession(headers)
      if (!session || session.session.userId !== session.user.id)
        return organizationResponse(401, "UNAUTHENTICATED")
      if (action !== undefined && !(await hasEmptyJsonBody(request)))
        return organizationResponse(400, "INVALID_INPUT")

      // Unlike the provider's single-organization read, listing does not clear
      // the active selection when the requested organization is not a membership.
      const memberships = await provider.listOrganizations({ headers })
      if (!memberships.some(({ id }) => id === organizationId))
        return organizationResponse(404, "NOT_FOUND")

      const body = { organizationId }
      if (action === "leave") {
        // The provider checks live membership again and owns the sole-owner rule.
        const left = await provider.leaveOrganization({ headers, body })
        if (
          left?.organizationId !== organizationId ||
          left.userId !== session.user.id
        )
          return organizationResponse(503, "UNAVAILABLE")
      } else {
        const canDelete =
          !disableOrganizationDeletion &&
          (
            await provider.hasPermission({
              headers,
              body: {
                organizationId,
                permissions: { organization: ["delete"] }
              }
            })
          ).success
        if (action === undefined)
          return Response.json(
            { organizationId, canDelete },
            { headers: privateOrganizationHeaders }
          )
        if (!canDelete) return organizationResponse(403, "FORBIDDEN")

        const deleted = await provider.deleteOrganization({ headers, body })
        if (deleted?.id !== organizationId)
          return organizationResponse(503, "UNAVAILABLE")
      }
      return Response.json(
        { organizationId, action },
        { headers: privateOrganizationHeaders }
      )
    } catch (cause) {
      return providerFailure(cause)
    }
  }
}
