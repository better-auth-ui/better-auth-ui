import { dashPlugin, dashLocalization } from "@better-auth-ui/core/plugins/dash"
import type { AuthSettings } from "@better-auth-ui/effect-ui"
import { Array, Option, Record, Schema } from "effect"

export { dashPlugin }

const Registration = Schema.Struct({
  user: Schema.Boolean,
  organization: Schema.Boolean,
  admin: Schema.Boolean,
  pageSize: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })),
  showIpAddress: Schema.Boolean,
  localization: Schema.Struct({
    ...Record.map(dashLocalization, () => Schema.String),
    eventLabels: Schema.Record(Schema.String, Schema.String)
  }),
  viewPaths: Schema.Struct({
    settings: Schema.Struct({
      activity: Schema.String.check(
        Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u)
      )
    })
  })
})
export type DashOptions = typeof Registration.Type

export function readDashOptions(
  settings: Pick<AuthSettings["Service"], "plugins">
) {
  return Array.findFirst(settings.plugins, (p) => p.id === dashPlugin.id).pipe(
    Option.flatMap(Schema.decodeUnknownOption(Registration))
  )
}

export type DashViewer = {
  readonly id: string
  readonly organizations: Readonly<
    globalThis.Record<string, "owner" | "admin" | "member">
  >
  readonly canAudit: boolean
  readonly auditUsers?: readonly string[]
}

export type DashContext = { readonly url: URL; readonly viewer: DashViewer }

const manages = (role: string) => role === "owner" || role === "admin"

export type DashScope =
  | { readonly scope: "own" | "all"; readonly organizationId?: string }
  | { readonly scope: "user"; readonly userId: string }

export function dashRoute(
  options: DashOptions,
  { url, viewer }: DashContext
): Option.Option<DashScope> {
  if (!viewer.id.trim() || url.search || url.hash) {
    return Option.none()
  }
  const path = options.viewPaths.settings.activity
  const parts = url.pathname.split("/")
  if (parts.at(-1) !== path) {
    return Option.none()
  }
  if (options.user && url.pathname === `/settings/${path}`) {
    return Option.some({ scope: "own" as const })
  }
  const organizationId = parts[2]
  if (
    options.organization &&
    parts.length === 4 &&
    parts[1] === "organization" &&
    organizationId &&
    Object.hasOwn(viewer.organizations, organizationId)
  ) {
    const role = viewer.organizations[organizationId]
    if (role === "member") {
      return Option.some({ scope: "own" as const, organizationId })
    }
    if (role && manages(role)) {
      return Option.some({ scope: "all" as const, organizationId })
    }
  }
  if (
    !options.admin ||
    !viewer.canAudit ||
    !Array.some(Object.values(viewer.organizations), manages)
  ) {
    return Option.none()
  }
  if (url.pathname === `/admin/${path}`) {
    return Option.some({ scope: "all" as const })
  }
  const userId = parts[3]
  if (
    parts.length === 5 &&
    parts[1] === "admin" &&
    parts[2] === "users" &&
    userId &&
    viewer.auditUsers?.includes(userId)
  ) {
    return Option.some({ scope: "user" as const, userId })
  }
  return Option.none()
}
