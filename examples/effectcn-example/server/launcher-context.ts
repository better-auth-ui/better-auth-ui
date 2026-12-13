import { Schema } from "effect"
import { OrganizationSnapshotSchema } from "../src/components/auth/organization/commands.ts"
import { RecipientInvitationsSchema } from "../src/components/auth/organization/recipient-commands.ts"
import { readInvitationAuthRoute } from "../src/invitation-auth-route.ts"
import { resolveOrganizationRoutes } from "../src/organization-route-config.ts"
import { launcherOrganizations } from "./launcher-organizations.ts"
import { organizationSettingsApiPath } from "./organization-settings.ts"

const routes = resolveOrganizationRoutes({ teamsEnabled: true })
const isInbox = Schema.is(
  Schema.Struct({ invitations: RecipientInvitationsSchema })
)
const isSnapshot = Schema.is(OrganizationSnapshotSchema)

export async function launcherContext(
  request: Request,
  dispatch: (request: Request) => Promise<Response>,
  html: string
): Promise<string | undefined> {
  const url = new URL(request.url)
  const route = routes.read(url.pathname)
  const requestedSlug =
    route && route.page !== "organizations" ? route.slug : undefined
  const invitationId = readInvitationAuthRoute(url, routes.acceptInvitationHref)
  const cookie = request.headers.get("cookie")
  if (
    request.method !== "GET" ||
    !cookie ||
    (!invitationId && !requestedSlug)
  ) {
    return undefined
  }

  const path = invitationId
    ? `${organizationSettingsApiPath}/user-invitations`
    : organizationSettingsApiPath
  const response = await launcherOrganizations(
    new Request(new URL(path, url), { headers: { cookie } }),
    (read) => {
      const target = new URL(read.url)
      target.searchParams.set("disableRefresh", "true")
      return dispatch(new Request(target, { headers: read.headers }))
    }
  )
  if (!response?.ok) {
    return undefined
  }

  const payload: unknown = await response.json()
  let marker: string
  if (invitationId) {
    if (
      !isInbox(payload) ||
      !payload.invitations.some(({ id }) => id === invitationId)
    ) {
      return undefined
    }
    marker = 'data-organization-invitation="true"'
  } else {
    if (!isSnapshot(payload)) {
      return undefined
    }
    const membership = payload.organizations.find(
      ({ slug }) => slug === requestedSlug
    )
    if (!membership) {
      return undefined
    }
    const encoded = encodeURIComponent(JSON.stringify(membership))
    marker = `data-organization-context="${encoded}"`
  }

  return html.replace('<main id="app"', () => `<main id="app" ${marker}`)
}
