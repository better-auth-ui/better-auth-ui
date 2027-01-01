import { Array, Layer, Option, Redacted, Schema } from "effect"
import { BrowserHost } from "effect/ui/html"
import {
  baseAuthViewPaths,
  defaultOrganizationSlugPrefix,
  organizationAuthViewPaths,
  organizationPlugin as routePlugin,
  resolveOrganizationAuthViewPaths,
  resolveOrganizationDynamicAccessControl,
  resolveOrganizationLogoOptions,
  resolveOrganizationModelFields,
  resolveOrganizationRoutes,
  type OrganizationAuthViewPaths,
  type OrganizationLogoOptions,
  type OrganizationOptions,
  type OrganizationPluginOptions as OrganizationRoutePluginOptions,
  type OrganizationViewPaths
} from "../../../organization-route-config"
import { invitationCancellationLive } from "./cancel-invitation-live"
import { validRoleScopeId } from "./dynamic-role-create-commands"
import { dynamicRoleLiveLayer } from "./dynamic-role-live"
import { organizationLifecycleLayer } from "./lifecycle-live"
import { organizationViewLayer } from "./live"
import { memberRemovalLiveLayer } from "./member-removal-live"
import { memberRoleLiveLayer } from "./member-role-live"
import { OrganizationDangerZone } from "./organization-danger-zone"
import { OrganizationPeople } from "./organization-people"
import { OrganizationProfile } from "./organization-profile"
import { OrganizationRoles } from "./organization-roles"
import {
  OrganizationSwitcher,
  OrganizationSwitcherEvent
} from "./organization-switcher"
import { Organizations } from "./organizations"
import { organizationPeopleLayer } from "./people-live"
import { organizationProfileLayer } from "./profile-live"
import { recipientLiveLayer } from "./recipient-live"
import { UserInvitations } from "./user-invitations"

// Keep the registry copy compatible with the SDK without requiring the private package.
const organizationPluginId = "organization"

type PresentationOptions = {
  readonly localization?: Readonly<globalThis.Record<string, string>>
  readonly roles?: Readonly<globalThis.Record<string, string>>
  readonly additionalRoles?: Readonly<globalThis.Record<string, string>>
}

export type OrganizationPluginOptions = OrganizationRoutePluginOptions &
  PresentationOptions

type ConfiguredOrganizationPlugin = ReturnType<typeof routePlugin> &
  OrganizationOptions & {
    readonly organizationPresentation?: PresentationOptions
  }

type PngLogoOptions = Extract<
  OrganizationLogoOptions,
  { readonly extension?: "png" }
>

/** Carries presentation overrides for AuthSettings consumers without importing Core. */
export function organizationPlugin(
  options?: Omit<OrganizationPluginOptions, "logo"> & {
    readonly logo?: PngLogoOptions
  }
): Omit<ConfiguredOrganizationPlugin, "logo"> & {
  readonly logo?: PngLogoOptions
}
export function organizationPlugin(
  options?: OrganizationPluginOptions
): ConfiguredOrganizationPlugin
export function organizationPlugin({
  localization,
  roles,
  additionalRoles,
  logo: inputLogo,
  ...routeOptions
}: OrganizationPluginOptions = {}): ConfiguredOrganizationPlugin {
  const logo = resolveOrganizationLogoOptions(inputLogo)
  return {
    ...routePlugin(routeOptions),
    ...(logo === undefined ? {} : { logo }),
    ...(localization !== undefined ||
    roles !== undefined ||
    additionalRoles !== undefined
      ? {
          organizationPresentation: {
            ...(localization === undefined ? {} : { localization }),
            ...(roles === undefined ? {} : { roles }),
            ...(additionalRoles === undefined ? {} : { additionalRoles })
          }
        }
      : {})
  }
}

export const OrganizationViewPathsSchema = Schema.Struct({
  auth: Schema.optionalKey(
    Schema.Struct({ acceptInvitation: Schema.optionalKey(Schema.String) })
  ),
  settings: Schema.optionalKey(
    Schema.Struct({ organizations: Schema.optionalKey(Schema.String) })
  ),
  organization: Schema.optionalKey(
    Schema.Struct({
      settings: Schema.optionalKey(Schema.String),
      people: Schema.optionalKey(Schema.String),
      roles: Schema.optionalKey(Schema.String)
    })
  )
})

export function readOrganizationOptions(settings: {
  readonly plugins: readonly { readonly id: string }[]
}): OrganizationOptions {
  const plugin = Option.getOrUndefined(
    Array.findFirst(settings.plugins, ({ id }) => id === organizationPluginId)
  )
  const checkSlug =
    plugin && "checkSlug" in plugin ? plugin.checkSlug : undefined
  const hideSlug = plugin && "hideSlug" in plugin ? plugin.hideSlug : undefined
  const logo =
    plugin && "logo" in plugin
      ? resolveOrganizationLogoOptions(plugin.logo)
      : undefined
  const slug = plugin && "slug" in plugin ? plugin.slug : undefined
  const slugPrefix =
    plugin && "slugPrefix" in plugin ? plugin.slugPrefix : undefined
  const modelFields = resolveOrganizationModelFields(plugin)
  const dynamicAccessControl =
    plugin && "dynamicAccessControl" in plugin
      ? resolveOrganizationDynamicAccessControl(plugin.dynamicAccessControl)
      : undefined

  return {
    slug: typeof slug === "string" ? slug : null,
    slugPrefix:
      typeof slugPrefix === "string"
        ? slugPrefix
        : defaultOrganizationSlugPrefix,
    ...(dynamicAccessControl === undefined ? {} : { dynamicAccessControl }),
    ...(typeof checkSlug === "boolean" ? { checkSlug } : {}),
    ...(typeof hideSlug === "boolean" ? { hideSlug } : {}),
    ...(logo === undefined ? {} : { logo }),
    ...(modelFields === undefined ? {} : { modelFields }),
    ...(plugin && "viewPaths" in plugin
      ? {
          viewPaths: Schema.decodeUnknownSync(OrganizationViewPathsSchema)(
            plugin.viewPaths
          )
        }
      : {})
  }
}

export {
  baseAuthViewPaths,
  organizationAuthViewPaths,
  resolveOrganizationAuthViewPaths,
  resolveOrganizationRoutes,
  type OrganizationAuthViewPaths,
  type OrganizationOptions,
  type OrganizationViewPaths
}

export function mountOrganizationSwitcher(
  header: HTMLElement,
  {
    organizationOptions,
    onNavigate
  }: {
    readonly organizationOptions: OrganizationOptions
    readonly onNavigate?: (slug: string | null) => void
  }
) {
  const routes = resolveOrganizationRoutes(organizationOptions)
  const navigate =
    onNavigate ??
    ((slug: string | null) => {
      window.location.assign(
        slug === null ? "/settings/account" : routes.href(slug, "settings")
      )
    })
  return BrowserHost.mount(
    OrganizationSwitcher,
    {
      organizationOptions,
      routeSlug: organizationOptions.slug,
      slugPrefix: organizationOptions.slugPrefix
    },
    header,
    {
      onEmit: (event) => {
        if (OrganizationSwitcherEvent.is("NavigateToOrganization")(event)) {
          navigate(event.slug)
        }
      }
    }
  )
}

export function mountOrganizationsSettings(
  { list, inbox }: { readonly list: HTMLElement; readonly inbox: HTMLElement },
  organizationOptions: OrganizationOptions
) {
  return Layer.mergeAll(
    BrowserHost.mount(
      Organizations,
      {
        organizationOptions,
        slugPrefix: organizationOptions.slugPrefix,
        settingsSegment:
          organizationOptions.viewPaths?.organization?.settings ?? "settings"
      },
      list
    ),
    BrowserHost.mount(UserInvitations, {}, inbox)
  )
}

export type OpenedOrganizationPage = {
  readonly page: "settings" | "people" | "roles"
  readonly slug: string
  readonly organizationId: string
  readonly organizationName: string
}

export function mountOrganizationPage(
  {
    outlet,
    dangerZone
  }: { readonly outlet: HTMLElement; readonly dangerZone: HTMLElement },
  {
    page,
    organizationOptions
  }: {
    readonly page: OpenedOrganizationPage
    readonly organizationOptions: OrganizationOptions
  }
) {
  const { organizationId, organizationName, slug } = page
  const routes = resolveOrganizationRoutes(organizationOptions)
  if (page.page === "roles") {
    if (
      organizationOptions.dynamicAccessControl?.enabled !== true ||
      !validRoleScopeId.test(organizationId) ||
      routes.read(routes.href(slug, "roles"))?.page !== "roles"
    ) {
      return Layer.empty
    }
    return BrowserHost.mount(
      OrganizationRoles,
      {
        organizationId,
        permissions: organizationOptions.dynamicAccessControl.permissions
      },
      outlet
    )
  }
  if (page.page === "people") {
    let completed = false
    return BrowserHost.mount(
      OrganizationPeople,
      { organizationId, organizationName },
      outlet,
      {
        onEmit: (receipt) => {
          const route = routes.read(window.location.pathname)
          if (
            completed ||
            receipt.organizationId !== organizationId ||
            route?.page !== "people" ||
            route.slug !== slug
          )
            return
          completed = true
          window.location.assign(routes.organizationsHref)
        }
      }
    )
  }

  return Layer.mergeAll(
    BrowserHost.mount(
      OrganizationProfile,
      {
        organizationId,
        organizationOptions,
        slugPrefix: organizationOptions.slugPrefix
      },
      outlet,
      {
        onEmit: ({ profile }) => {
          const updated = Redacted.value(profile)
          if (updated.id === organizationId && updated.slug !== slug) {
            const { search, hash } = window.location
            window.location.replace(
              routes.href(updated.slug, "settings") + search + hash
            )
          }
        }
      }
    ),
    BrowserHost.mount(
      OrganizationDangerZone,
      { organizationId, name: organizationName, slug },
      dangerZone,
      {
        onEmit: () => {
          window.location.assign(routes.organizationsHref)
        }
      }
    )
  )
}

export const organizationCommandsLive = Layer.mergeAll(
  organizationViewLayer(),
  dynamicRoleLiveLayer(),
  organizationProfileLayer(),
  organizationPeopleLayer(),
  memberRoleLiveLayer(),
  memberRemovalLiveLayer(),
  invitationCancellationLive(),
  organizationLifecycleLayer(),
  recipientLiveLayer()
)
