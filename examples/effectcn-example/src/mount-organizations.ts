import {
  registeredApiKeys,
  mountOrganizationKeys
} from "./organization-api-key-host"
import { rosterProps } from "./components/auth/organization/people-roster"
import {
  AuthSettings,
  readOrganizationPresentation
} from "@better-auth-ui/effect-ui"
import {
  Effect,
  type Layer,
  Option,
  Redacted,
  Schema,
  type Scope,
  Stream
} from "effect"
import { Command, Subscription, UiSchema } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import {
  OrganizationSchema,
  type Organization,
  type OrganizationPage,
  type OrganizationSnapshot,
  OrganizationSnapshotSchema,
  ReadOrganizations,
  SnapshotResult
} from "./components/auth/organization/commands"
import {
  OrganizationSwitcher,
  OrganizationSwitcherEvent
} from "./components/auth/organization/organization-switcher"
import {
  Organizations,
  type OrganizationsProps
} from "./components/auth/organization/organizations"
import { creationOptionsFields } from "./components/auth/organization/create-organization-dialog"
import { DynamicRolePermissionLabels } from "./components/auth/organization/dynamic-role-permission-labels"
import { OrganizationRoles } from "./components/auth/organization/organization-roles"
import { OrganizationTeams } from "./components/auth/organization/organization-teams"
import { teamCatalogueLiveLayer } from "./components/auth/organization/team-catalogue-live"
import { resolveOrganizationRoutes } from "./organization-route-config"
import {
  organizationIcon,
  organizationMark
} from "./components/auth/organization/presentation"
import {
  OrganizationDangerZone,
  OrganizationPeople,
  UserInvitations,
  readOrganizationOptions,
  type organizationCommandsLive
} from "./components/auth/organization"
import {
  OrganizationProfile,
  organizationProfileOptionsField
} from "./components/auth/organization/organization-profile"
import { LifecycleReceipt } from "./components/auth/organization/lifecycle-commands"
import { OrganizationMemberPageRequestSchema } from "./components/auth/organization/people-commands"
import { invitationRoleLabelsField } from "./components/auth/organization/invite-member-dialog"
import { lifecycleCopy } from "./components/auth/organization/lifecycle-dialog"
import { toaster } from "./components/ui/toaster"
import {
  replaceWithOrganizationLifecycleFeedback,
  takeOrganizationLifecycleFeedback
} from "./organization-lifecycle-feedback"
import { ConfirmedOrganizationProfile } from "./components/auth/organization/profile-commands"
import {
  icon,
  navItemClass,
  navListClass
} from "./components/auth/settings/security/presentation"

const OrganizationsPageEvent = UiSchema.TaggedEnum({
  OrganizationCreated: { snapshot: OrganizationSnapshotSchema },
  MembershipsRefreshed: { snapshot: OrganizationSnapshotSchema }
})

const OrganizationsPageMessage = UiSchema.TaggedEnum({
  OrganizationCreated: { snapshot: OrganizationSnapshotSchema },
  AcceptedInvitation: {},
  SettledMembershipRefresh: { result: SnapshotResult }
})

const refreshMemberships = ReadOrganizations.make().pipe(
  Command.map((result) =>
    OrganizationsPageMessage.SettledMembershipRefresh({ result })
  )
)

const LifecycleToastMessage = UiSchema.TaggedEnum({ Mounted: {} })

const OrganizationLifecycleToast = Html.component({
  name: "OrganizationLifecycleToast",
  props: Schema.Struct({ action: LifecycleReceipt.fields.action }),
  model: Schema.Null,
  message: LifecycleToastMessage,
  restore: false
}).make({
  init: () => null,
  subscriptions: () => [
    Subscription.make(
      "organization-lifecycle-toast",
      Stream.succeed(LifecycleToastMessage.Mounted())
    )
  ],
  update: {
    Mounted: ($) =>
      $.send(ToastProvider, {
        _tag: "RequestedAdd",
        toast: {
          id: "organization-lifecycle-success",
          title: lifecycleCopy[$.props.action].success,
          type: "success"
        }
      })
  },
  parts: () => ({})
})

const OrganizationsPage = Html.component({
  name: "OrganizationsPage",
  props: Schema.Struct({
    ...creationOptionsFields,
    snapshot: Schema.optionalKey(OrganizationSnapshotSchema),
    createDisabled: Schema.optionalKey(Schema.Boolean),
    slugPrefix: Schema.String,
    organizationsHref: Schema.String,
    settingsSegment: Schema.optionalKey(Schema.String),
    lifecycleFeedback: Schema.optionalKey(LifecycleReceipt.fields.action),
    recipientPresentation: Schema.Struct({
      verificationRequired: Schema.optionalKey(Schema.Boolean),
      roles: Schema.Record(Schema.String, Schema.String),
      localization: Schema.Record(Schema.String, Schema.String)
    })
  }),
  model: Schema.Null,
  message: OrganizationsPageMessage,
  events: OrganizationsPageEvent
}).make({
  init: () => null,
  update: {
    OrganizationCreated: ($, { snapshot }) =>
      $.emit(OrganizationsPageEvent.OrganizationCreated({ snapshot })),

    AcceptedInvitation: ($) =>
      $.run(Command.interrupt(ReadOrganizations)).run(refreshMemberships),

    SettledMembershipRefresh: ($, { result }) =>
      SnapshotResult.is("Loaded")(result)
        ? $.emit(
            OrganizationsPageEvent.MembershipsRefreshed({
              snapshot: result.snapshot
            })
          )
        : $
  },
  view: (h) => {
    const { lifecycleFeedback } = h.props
    return h.div.class("flex w-full flex-col gap-4 md:gap-6").children(
      h.nav
        .attr("aria-label", "Settings")
        .class("-my-1 -mr-4 min-w-0 overflow-x-auto py-1 sm:mr-0")
        .children(
          h.div.class(navListClass).children(
            h.a
              .attr("href", "/settings/account")
              .class(navItemClass(false))
              .children(icon(h, "account"), "Account"),
            h.a
              .attr("href", "/settings/security")
              .class(navItemClass(false))
              .children(icon(h, "shield"), "Security"),
            h.a
              .attrs({
                href: h.props.organizationsHref,
                "aria-current": "page"
              })
              .class(navItemClass(true))
              .children(icon(h, "organization"), "Organizations")
          )
        ),
      Organizations(h, {
        props: h.props,
        onEmit: {
          OrganizationCreated: ({ snapshot }) =>
            OrganizationsPageMessage.OrganizationCreated({ snapshot })
        }
      }),
      UserInvitations(h, {
        key: "user-invitations",
        props: h.props.recipientPresentation,
        onEmit: {
          Accepted: () => OrganizationsPageMessage.AcceptedInvitation()
        }
      }),
      lifecycleFeedback !== undefined &&
        toaster(h, () =>
          OrganizationLifecycleToast(h, {
            props: { action: lifecycleFeedback },
            view: () => h.span.attr("hidden", "")
          })
        )
    )
  }
})

const OrganizationContextEvent = UiSchema.TaggedEnum({
  ProfileChanged: { profile: ConfirmedOrganizationProfile },
  Completed: LifecycleReceipt.fields
})

const OrganizationContextData = Schema.Struct({
  ...OrganizationSchema.fields,
  organizationMemberPageSize: Schema.optionalKey(
    OrganizationMemberPageRequestSchema.fields.limit
  )
})

const OrganizationContextDef = Html.component({
  name: "OrganizationContext",
  props: Schema.Struct({
    ...OrganizationContextData.fields,
    ...organizationProfileOptionsField,
    ...invitationRoleLabelsField,
    localization: rosterProps.localization,
    page: Schema.Literals(["settings", "people", "roles", "teams"]),
    slugPrefix: Schema.String,
    organizationsHref: Schema.String,
    settingsHref: Schema.String,
    peopleHref: Schema.String,
    rolesHref: Schema.optionalKey(Schema.String),
    permissionLabels: Schema.optionalKey(DynamicRolePermissionLabels),
    teamsHref: Schema.optionalKey(Schema.String)
  }),
  model: Schema.Null,
  message: OrganizationContextEvent,
  events: OrganizationContextEvent
})

const organizationContextHeader = OrganizationContextDef.fragment((h) => {
  const { name, slug, slugPrefix, organizationsHref, organizationOptions } =
    h.props
  return h.header.class("flex min-w-0 flex-col gap-2").children(
    h.div.class("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2").children(
      h.a
        .attr("href", organizationsHref)
        .class(
          "inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md text-sm font-medium underline underline-offset-4 focus-visible:outline-1 focus-visible:outline-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        )
        .children(
          h.svg
            .attrs({
              viewBox: "0 0 24 24",
              fill: "none",
              stroke: "currentColor",
              "stroke-width": "2",
              "stroke-linecap": "round",
              "stroke-linejoin": "round",
              "aria-hidden": "true"
            })
            .class("size-4 shrink-0")
            .children(h.path.attr("d", "m12 19-7-7 7-7m-7 7h14")),
          "Organizations"
        ),
      h.div
        .class("flex min-w-0 flex-[1_1_12rem] items-center gap-2")
        .children(
          organizationMark(h, true, h.props),
          h.div
            .class("min-w-0")
            .children(
              h.h1
                .class("text-sm/tight font-semibold wrap-anywhere")
                .children(name),
              !organizationOptions?.hideSlug &&
                h.p
                  .class("text-xs/tight wrap-anywhere text-muted-foreground")
                  .children(`${slugPrefix}${slug}`)
            )
        )
    ),
    organizationContextNav(h)
  )
})

const organizationContextNav = OrganizationContextDef.fragment((h) =>
  h.nav
    .attr("aria-label", "Organization")
    .class(
      "inline-flex w-fit items-center rounded-lg bg-muted p-[3px] text-muted-foreground",
      h.props.teamsHref === undefined ? "h-8" : "min-h-8 max-w-full flex-wrap"
    )
    .children(
      organizationContextLink(h, "settings", h.props.settingsHref),
      organizationContextLink(h, "people", h.props.peopleHref),
      h.props.rolesHref !== undefined &&
        organizationContextLink(h, "roles", h.props.rolesHref),
      h.props.teamsHref !== undefined &&
        organizationContextLink(h, "teams", h.props.teamsHref)
    )
)

const organizationContextLink = OrganizationContextDef.fragment(
  (h, view: OrganizationPage, href: string) => {
    const current = h.props.page === view
    const labels = {
      settings: "Settings",
      people: "People",
      roles: "Roles",
      teams: "Teams"
    }
    const marks = {
      settings: () => organizationIcon(h, "settings"),
      people: () => icon(h, "account"),
      roles: () => icon(h, "shield"),
      teams: () => organizationIcon(h, "briefcase")
    }
    return h.a
      .attrs({
        href,
        "aria-current": current ? "page" : undefined
      })
      .class(
        "inline-flex h-[calc(100%-1px)] items-center justify-center gap-1 rounded-md border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap hover:text-foreground focus-visible:border-ring focus-visible:outline-1 focus-visible:outline-ring focus-visible:ring-3 focus-visible:ring-ring/50",
        current
          ? "bg-background text-foreground shadow-sm dark:border-input dark:bg-input/30"
          : "text-foreground/60 dark:text-muted-foreground"
      )
      .children(
        marks[view]().class(
          view === "settings"
            ? "text-muted-foreground"
            : "shrink-0 text-muted-foreground"
        ),
        labels[view]
      )
  }
)

const organizationRolesPanel = OrganizationContextDef.fragment(
  (h) =>
    h.props.rolesHref !== undefined &&
    OrganizationRoles(h, {
      key: h.props.id,
      props: {
        organizationId: h.props.id,
        ...(h.props.permissionLabels !== undefined && {
          permissions: h.props.permissionLabels
        })
      }
    })
)

const organizationTeamsPanel = OrganizationContextDef.fragment(
  (h) =>
    h.props.teamsHref !== undefined &&
    OrganizationTeams(h, {
      key: h.props.id,
      props: { organizationId: h.props.id }
    })
)

function acceptsLifecycleAction(
  page: OrganizationPage,
  action: typeof LifecycleReceipt.Type.action
) {
  return page === "settings" || (page === "people" && action === "leave")
}

const OrganizationContext = OrganizationContextDef.make({
  init: () => null,
  update: {
    ProfileChanged: ($, event) => $.emit(event),

    Completed: ($, event) =>
      acceptsLifecycleAction($.props.page, event.action) &&
      event.organizationId === $.props.id
        ? $.emit(event)
        : $
  },
  view: (h) =>
    h.section.class("flex min-w-0 flex-col gap-4 md:gap-6").children(
      organizationContextHeader(h),
      h.props.page === "roles" && organizationRolesPanel(h),
      h.props.page === "teams" && organizationTeamsPanel(h),
      h.props.page === "people" &&
        OrganizationPeople(h, {
          key: h.props.id,
          props: {
            organizationId: h.props.id,
            organizationName: h.props.name,
            ...(h.props.roles !== undefined && { roles: h.props.roles }),
            ...(h.props.localization !== undefined && {
              localization: h.props.localization
            }),
            ...(h.props.organizationMemberPageSize !== undefined && {
              pageSize: h.props.organizationMemberPageSize
            })
          },
          onEmit: { Completed: OrganizationContextEvent.Completed }
        }),
      h.props.page === "settings" && [
        OrganizationProfile(h, {
          key: h.props.id,
          props: {
            organizationId: h.props.id,
            slugPrefix: h.props.slugPrefix,
            ...(h.props.organizationOptions === undefined
              ? {}
              : { organizationOptions: h.props.organizationOptions })
          },
          onEmit: {
            ProfileChanged: ({ profile }) =>
              OrganizationContextEvent.ProfileChanged({ profile })
          }
        }),
        OrganizationDangerZone(h, {
          key: h.props.id,
          props: {
            organizationId: h.props.id,
            name: h.props.name,
            slug: h.props.slug,
            ...(h.props.logo === undefined ? {} : { logo: h.props.logo })
          },
          onEmit: {
            Completed: (receipt) => OrganizationContextEvent.Completed(receipt)
          }
        })
      ]
    )
})

type OrganizationServices =
  | AuthSettings
  | Layer.Success<typeof organizationCommandsLive>

type MountOptions = {
  readonly root: HTMLElement
  readonly headerAccount: HTMLElement | null
  readonly personalIdentity?: { name: string; image?: string | null }
  readonly layer: Layer.Layer<OrganizationServices>
}

function switcherSlot(headerAccount: HTMLElement | null, personal = false) {
  if (!headerAccount) return Option.none()
  const slot = document.createElement("div")
  slot.className = personal ? "min-w-0 max-w-[min(55vw,20rem)]" : "max-w-[45vw]"
  const sibling = headerAccount.previousElementSibling
  const selector = 'button[disabled][aria-label="Organization"]'
  const placeholder = sibling?.matches(selector)
    ? sibling
    : sibling?.querySelector(selector)
  if (placeholder) {
    if (placeholder.parentElement !== headerAccount.parentElement) {
      placeholder.parentElement?.classList.replace(
        "min-w-[calc-size(min-content,round(size,1px))]",
        "min-w-0"
      )
    }
    placeholder.replaceWith(slot)
  } else {
    headerAccount.before(slot)
  }
  return Option.some(slot)
}

function preserveLocationSuffix(href: string) {
  return `${href}${window.location.search}${window.location.hash}`
}

function navigateToOrganization(
  routes: ReturnType<typeof resolveOrganizationRoutes>,
  slug: string | null
) {
  const href =
    slug === null ? "/settings/account" : routes.href(slug, "settings")
  if (href !== window.location.pathname)
    window.location.assign(preserveLocationSuffix(href))
}

function runOrganizationPage(
  app: Effect.Effect<void, never, Scope.Scope | OrganizationServices>,
  layer: MountOptions["layer"]
) {
  return app.pipe(Effect.scoped, Effect.provide(layer), Effect.runFork)
}

export function mountOrganizationContext({
  root,
  headerAccount,
  layer,
  page: openedPage,
  teamsEnabled = false
}: MountOptions & {
  readonly page: OrganizationPage
  readonly teamsEnabled?: boolean
}) {
  const encoded = root.dataset["organizationContext"]
  if (!encoded) return undefined
  delete root.dataset["organizationContext"]
  let input: unknown
  try {
    input = JSON.parse(decodeURIComponent(encoded))
  } catch {
    // Keep the server-rendered identity visible if hydration data is malformed.
    return undefined
  }
  const maybeContext = Schema.decodeUnknownOption(OrganizationContextData)(
    input
  )
  if (Option.isNone(maybeContext)) return undefined
  const { organizationMemberPageSize, ...identity } = maybeContext.value
  document.title = `${identity.name} · EffectCN Example`
  root.className = "mx-auto w-full max-w-3xl grow p-4 md:p-6"
  // BrowserHost appends its view; drop the server fallback once its identity is decoded.
  root.replaceChildren()
  const app = Effect.gen(function* () {
    const settings = yield* AuthSettings
    const options = readOrganizationOptions(settings)
    const { slug: routeSlug, slugPrefix } = options
    const presentation =
      openedPage === "people"
        ? readOrganizationPresentation(settings)
        : undefined
    const pageOf = presentation?.localization.pageOf
    const rowsPerPage = presentation?.localization.rowsPerPage
    const routes = resolveOrganizationRoutes({
      ...options,
      ...(teamsEnabled && { teamsEnabled: true })
    })
    const pageProps = (organization: Organization) => ({
      ...organization,
      organizationOptions: options,
      ...(presentation !== undefined && { roles: presentation.roles }),
      ...((pageOf !== undefined || rowsPerPage !== undefined) && {
        localization: {
          ...(pageOf !== undefined && { pageOf }),
          ...(rowsPerPage !== undefined && { rowsPerPage })
        }
      }),
      page: openedPage,
      ...(organizationMemberPageSize !== undefined && {
        organizationMemberPageSize
      }),
      slugPrefix,
      organizationsHref: routes.organizationsHref,
      settingsHref: routes.href(organization.slug, "settings"),
      peopleHref: routes.href(organization.slug, "people"),
      ...(routes.rolesEnabled && {
        rolesHref: routes.href(organization.slug, "roles"),
        ...(options.dynamicAccessControl !== undefined && {
          permissionLabels: options.dynamicAccessControl.permissions
        })
      }),
      ...(teamsEnabled && {
        teamsHref: routes.href(organization.slug, "teams")
      })
    })
    let currentSlug = routeSlug ?? identity.slug
    let updateHeader: ((organization: Organization) => void) | undefined
    const slot = switcherSlot(headerAccount)
    if (Option.isSome(slot)) {
      const header = yield* BrowserHost.mountEffect(
        OrganizationSwitcher,
        { slugPrefix, organizationOptions: options, routeSlug: currentSlug },
        slot.value,
        {
          head: false,
          onEmit: (event) => {
            if (OrganizationSwitcherEvent.is("NavigateToOrganization")(event))
              navigateToOrganization(routes, event.slug)
          }
        }
      )
      updateHeader = (organization) => {
        header.setProps({
          profileOverride: organization,
          organizationOptions: options,
          slugPrefix,
          routeSlug: organization.slug
        })
      }
    }
    let acceptsLifecycleCompletion = true
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        acceptsLifecycleCompletion = false
      })
    )
    const page = yield* BrowserHost.mountEffect(
      OrganizationContext,
      pageProps({ ...identity, slug: currentSlug }),
      root,
      {
        head: false,
        onEmit: OrganizationContextEvent.match({
          ProfileChanged: ({ profile }) => {
            const { id, name, slug, logo } = Redacted.value(profile)
            if (id !== identity.id) return

            const nextIdentity = {
              id,
              name,
              slug,
              ...(logo === null ? {} : { logo })
            }
            page.setProps(pageProps(nextIdentity))
            updateHeader?.(nextIdentity)
            document.title = `${name} · EffectCN Example`
            if (slug !== currentSlug) {
              currentSlug = slug
              window.history.replaceState(
                window.history.state,
                "",
                preserveLocationSuffix(routes.href(slug, openedPage))
              )
            }
          },
          Completed: ({ action, organizationId }) => {
            if (
              !acceptsLifecycleCompletion ||
              !acceptsLifecycleAction(openedPage, action) ||
              organizationId !== identity.id
            )
              return

            const route = routes.read(window.location.pathname)
            if (route?.page !== openedPage || route.slug !== currentSlug) return

            acceptsLifecycleCompletion = false
            replaceWithOrganizationLifecycleFeedback(
              routes.organizationsHref,
              action
            )
          }
        })
      }
    )
    const keys = registeredApiKeys(settings)
    if (openedPage === "settings" && keys?.organization)
      yield* mountOrganizationKeys(root, identity.id, currentSlug, keys)
    yield* Effect.never
  })
  return runOrganizationPage(
    app.pipe(Effect.provide(teamCatalogueLiveLayer())),
    layer
  )
}

export function mountPersonalSwitcher({
  headerAccount,
  personalIdentity,
  layer
}: MountOptions) {
  const slot = switcherSlot(headerAccount, true)
  if (Option.isNone(slot)) return undefined
  const app = Effect.gen(function* () {
    const options = readOrganizationOptions(yield* AuthSettings)
    const routes = resolveOrganizationRoutes(options)
    yield* BrowserHost.mountEffect(
      OrganizationSwitcher,
      {
        slugPrefix: options.slugPrefix,
        organizationOptions: options,
        routeSlug: null,
        ...(personalIdentity && { personalIdentity })
      },
      slot.value,
      {
        head: false,
        onEmit: (event) => {
          if (OrganizationSwitcherEvent.is("NavigateToOrganization")(event))
            navigateToOrganization(routes, event.slug)
        }
      }
    )
    yield* Effect.never
  })
  return runOrganizationPage(app, layer)
}

export function mountOrganizations({
  root,
  headerAccount,
  personalIdentity,
  layer
}: MountOptions) {
  const app = Effect.gen(function* () {
    const settings = yield* AuthSettings
    const options = readOrganizationOptions(settings)
    const { slugPrefix, viewPaths } = options
    const routes = resolveOrganizationRoutes(options)
    const settingsSegment = viewPaths?.organization?.settings
    const lifecycleFeedback = takeOrganizationLifecycleFeedback(
      routes.organizationsHref
    )
    const switcherProps = {
      slugPrefix,
      organizationOptions: options,
      ...(personalIdentity && { personalIdentity }),
      ...(viewPaths === undefined ? {} : { routeSlug: null })
    }
    let updateSwitcher: ((snapshot: OrganizationSnapshot) => void) | undefined
    let listProps: OrganizationsProps & {
      readonly slugPrefix: string
      readonly organizationsHref: string
      readonly lifecycleFeedback?: typeof LifecycleReceipt.Type.action
      readonly recipientPresentation: ReturnType<
        typeof readOrganizationPresentation
      > & { readonly verificationRequired: boolean }
    } = {
      slugPrefix,
      organizationOptions: options,
      organizationsHref: routes.organizationsHref,
      recipientPresentation: {
        ...readOrganizationPresentation(settings),
        verificationRequired: root.dataset["emailVerified"] === "false"
      },
      ...(settingsSegment === undefined ? {} : { settingsSegment }),
      ...(lifecycleFeedback === undefined ? {} : { lifecycleFeedback })
    }
    const refreshSnapshot = (snapshot: OrganizationSnapshot) => {
      listProps = { ...listProps, snapshot }
      page.setProps(listProps)
      updateSwitcher?.(snapshot)
    }
    const page = yield* BrowserHost.mountEffect(
      OrganizationsPage,
      listProps,
      root,
      {
        head: false,
        onEmit: ({ snapshot }) => {
          refreshSnapshot(snapshot)
        }
      }
    )
    if (lifecycleFeedback !== undefined) {
      const clearLifecycleFeedback = () => {
        const { lifecycleFeedback: _feedback, ...props } = listProps
        listProps = props
        page.setProps(listProps)
      }
      // A BFCache restore reuses the mounted view instead of consuming state again.
      window.addEventListener("pagehide", clearLifecycleFeedback, {
        once: true
      })
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          window.removeEventListener("pagehide", clearLifecycleFeedback)
        })
      )
    }
    const slot = switcherSlot(headerAccount, !!personalIdentity)
    if (Option.isSome(slot)) {
      const switcher = yield* BrowserHost.mountEffect(
        OrganizationSwitcher,
        switcherProps,
        slot.value,
        {
          head: false,
          onEmit: OrganizationSwitcherEvent.match({
            NavigateToOrganization: ({ slug }) => {
              navigateToOrganization(routes, slug)
            },
            SwitchPendingChanged: ({ pending }) => {
              listProps = { ...listProps, createDisabled: pending }
              page.setProps(listProps)
            },
            ActiveOrganizationChanged: ({ snapshot }) => {
              refreshSnapshot(snapshot)
            },
            OrganizationCreated: ({ snapshot }) => {
              refreshSnapshot(snapshot)
            }
          })
        }
      )
      updateSwitcher = (snapshot) => {
        switcher.setProps({ snapshot, ...switcherProps })
      }
    }
    yield* Effect.never
  })
  return runOrganizationPage(app, layer)
}
