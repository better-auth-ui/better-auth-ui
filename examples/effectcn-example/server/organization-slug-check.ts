import { APIError } from "better-auth/api"
import { Clock, Effect } from "effect"
import { readRecoveryBody } from "./fixture-password-recovery.ts"
import {
  creationEligibility,
  type resolveOrganizationCreationPolicy
} from "./organization-creation-policy.ts"
import {
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders,
  slugPattern
} from "./organization-settings.ts"

export const organizationSlugCheckPath = `${organizationSettingsApiPath}/check-slug`

export function hasOrganizationSlugCheck(api: object): api is {
  readonly checkOrganizationSlug: (input: {
    readonly headers: Headers
    readonly body: { readonly slug: string }
  }) => Promise<unknown>
} {
  return (
    "checkOrganizationSlug" in api &&
    typeof api.checkOrganizationSlug === "function"
  )
}

async function readSlug(request: Request): Promise<string | undefined> {
  const mediaType = request.headers
    .get("Content-Type")
    ?.split(";", 1)[0]
    ?.trim()
    .toLowerCase()
  if (mediaType !== "application/json") return undefined
  const body = await readRecoveryBody(request, { strictUtf8: true })
  if (!("text" in body)) return undefined
  try {
    const value: unknown = JSON.parse(body.text)
    if (
      typeof value === "object" &&
      value !== null &&
      Object.keys(value).length === 1 &&
      "slug" in value &&
      typeof value.slug === "string" &&
      value.slug.length <= 64 &&
      slugPattern.test(value.slug)
    )
      return value.slug
  } catch {
    return undefined
  }
  return undefined
}

function checkBudget() {
  const counts = new Map<string, number>()
  let resetAt = 0
  let total = 0
  return (userId: string) => {
    const now = Effect.runSync(Clock.currentTimeMillis)
    if (now >= resetAt) {
      resetAt = now + 60_000
      counts.clear()
      total = 0
    }
    // Both budgets are fixture-local. The aggregate cap also bounds tracked actors.
    const used = counts.get(userId) ?? 0
    if (used >= 20 || total >= 120) return false
    counts.set(userId, used + 1)
    total++
    return true
  }
}

const result = (available: boolean) =>
  Response.json({ available }, { headers: privateOrganizationHeaders })

export function createFixtureOrganizationSlugCheck({
  readSession,
  countMemberships,
  checkSlug,
  policy
}: {
  readonly readSession: (headers: Headers) => Promise<{
    readonly session: { readonly userId: string }
    readonly user: { readonly id: string }
  } | null>
  readonly countMemberships: (headers: Headers) => Promise<number>
  readonly checkSlug: (headers: Headers, slug: string) => Promise<unknown>
  readonly policy: ReturnType<typeof resolveOrganizationCreationPolicy>
}) {
  const takeCheck = checkBudget()

  return async (
    request: Request,
    checks: {
      readonly exact: boolean
      readonly sameSite: boolean
      readonly sessionHeaders: Headers
    }
  ) => {
    if (!checks.exact || request.method !== "POST")
      return organizationResponse(404, "NOT_FOUND")
    if (!checks.sameSite) return organizationResponse(403, "FORBIDDEN")
    const headers = checks.sessionHeaders
    if (!headers.has("Cookie"))
      return organizationResponse(401, "UNAUTHENTICATED")
    try {
      const live = await readSession(headers)
      if (!live || live.session.userId !== live.user.id)
        return organizationResponse(401, "UNAUTHENTICATED")
      if (!takeCheck(live.user.id))
        return organizationResponse(429, "RATE_LIMITED")
      const slug = await readSlug(request)
      if (slug === undefined) return organizationResponse(400, "INVALID_INPUT")
      const membershipCount =
        policy.allowUserToCreateOrganization &&
        policy.organizationLimit !== undefined
          ? await countMemberships(headers)
          : 0
      const eligibility = creationEligibility(policy, membershipCount)
      if (!eligibility.allowed)
        return organizationResponse(403, eligibility.code)

      // The provider looks in the global namespace. Never forward its response or error.
      try {
        const reply = await checkSlug(headers, slug)
        if (
          typeof reply === "object" &&
          reply !== null &&
          "status" in reply &&
          reply.status === true
        ) {
          return result(true)
        }
      } catch (cause) {
        if (
          cause instanceof APIError &&
          cause.status === "BAD_REQUEST" &&
          cause.body?.code === "ORGANIZATION_SLUG_ALREADY_TAKEN"
        )
          return result(false)
        throw cause
      }
      return organizationResponse(503, "UNAVAILABLE")
    } catch (cause) {
      if (cause instanceof APIError && cause.status === "UNAUTHORIZED")
        return organizationResponse(401, "UNAUTHENTICATED")
      return organizationResponse(503, "UNAVAILABLE")
    }
  }
}
