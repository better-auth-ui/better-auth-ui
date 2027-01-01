import { Array, Option, Schema } from "effect"
import { Command, type Component, UiSchema } from "effect/ui"
import { Menu } from "effect/ui/kit"
import { Html, HtmlCommand } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { resolveOrganizationRoutes } from "../../../organization-route-config"
import { UserAvatar } from "../../user/user-avatar"
import {
  type CreationEligibility,
  defaultOrganizationSlugPrefix,
  type Organization,
  type OrganizationSnapshot,
  OrganizationSchema,
  OrganizationSnapshotSchema,
  ReadOrganizations,
  SetActiveOrganization,
  SnapshotResult
} from "./commands"
import {
  CreateOrganizationDialog,
  creationDenialCopy,
  creationOptionsFields
} from "./create-organization-dialog"
import {
  createLabel,
  membershipSkeleton,
  organizationIcon,
  organizationMark
} from "./presentation"

const Load = UiSchema.TaggedEnum({
  Loading: {},
  Provided: {},
  Loaded: { snapshot: OrganizationSnapshotSchema },
  Unavailable: { signedOut: Schema.Boolean }
})
const Selection = UiSchema.TaggedEnum({
  Idle: {},
  Switching: {},
  Rejected: { signedOut: Schema.Boolean }
})
const Message = UiSchema.TaggedEnum({
  RetriedRead: {},
  SettledRead: { result: SnapshotResult },
  OpenedChoices: {},
  DismissedChoices: {},
  OpenedCreateDialog: {},
  DismissedCreateDialog: {},
  SelectedOrganization: { organizationId: Schema.String },
  SelectedPersonal: {},
  SettledSwitch: { result: SnapshotResult },
  CreatedOrganization: { snapshot: OrganizationSnapshotSchema },
  RestoredTriggerFocus: {}
})
export const OrganizationSwitcherEvent = UiSchema.TaggedEnum({
  NavigateToOrganization: { slug: Schema.NullOr(Schema.String) },
  ActiveOrganizationChanged: { snapshot: OrganizationSnapshotSchema },
  OrganizationCreated: { snapshot: OrganizationSnapshotSchema },
  SwitchPendingChanged: { pending: Schema.Boolean }
})

const props = Schema.Struct({
  ...creationOptionsFields,
  organizationOptions: Schema.optionalKey(
    Schema.Struct({
      ...creationOptionsFields.organizationOptions.schema.fields,
      slugPrefix: Schema.optionalKey(Schema.String),
      viewPaths: Schema.optionalKey(
        Schema.Struct({
          organization: Schema.optionalKey(
            Schema.Struct({ settings: Schema.optionalKey(Schema.String) })
          )
        })
      )
    })
  ),
  className: Schema.optionalKey(Schema.String),
  snapshot: Schema.optionalKey(OrganizationSnapshotSchema),
  hideCreate: Schema.optionalKey(Schema.Boolean),
  hideSettings: Schema.optionalKey(Schema.Boolean),
  personalIdentity: Schema.optionalKey(
    Schema.Struct({
      name: Schema.String,
      image: Schema.optionalKey(Schema.NullOr(Schema.String))
    })
  ),
  profileOverride: Schema.optionalKey(OrganizationSchema),
  slugPrefix: Schema.optionalKey(Schema.String),
  routeSlug: Schema.optionalKey(Schema.NullOr(Schema.String))
})
export type OrganizationSwitcherProps = typeof props.Type

const Model = Schema.Struct({
  load: Load,
  selection: Selection,
  open: Schema.Boolean,
  creating: Schema.Boolean
})
const Def = Html.component({
  name: "OrganizationSwitcher",
  props,
  model: Model,
  message: Message,
  events: OrganizationSwitcherEvent,
  restore: false
})

const trigger = Html.ref("OrganizationSwitcherTrigger", "button")
const restoreFocus = HtmlCommand.focus(trigger, () =>
  Message.RestoredTriggerFocus()
)
const read = ReadOrganizations.make().pipe(
  Command.map((result) => Message.SettledRead({ result }))
)
const idle = { selection: Selection.Idle(), open: false, creating: false }
const init = Def.init(($) => {
  if ($.props.snapshot !== undefined)
    return $.set({ ...idle, load: Load.Provided() })
  return $.set({ ...idle, load: Load.Loading() }).run(read)
})

const maybeSnapshot = (
  provided: OrganizationSnapshot | undefined,
  load: typeof Load.Type
) =>
  Option.orElse(Option.fromUndefinedOr(provided), () =>
    Load.is("Loaded")(load) ? Option.some(load.snapshot) : Option.none()
  )

const update = Def.update({
  RetriedRead: ($) =>
    Load.is("Unavailable")($.model.load)
      ? $.evolve({ load: Load.Loading() }).run(read)
      : $,

  SettledRead: ($, { result }) => {
    if (!Load.is("Loading")($.model.load)) return $
    const load = SnapshotResult.is("Loaded")(result)
      ? Load.Loaded({ snapshot: result.snapshot })
      : Load.Unavailable({ signedOut: SnapshotResult.is("SignedOut")(result) })
    return $.evolve({ load })
  },

  OpenedChoices: ($) => ($.model.creating ? $ : $.evolve({ open: true })),

  DismissedChoices: ($) =>
    $.model.open && !Selection.is("Switching")($.model.selection)
      ? $.evolve({ open: false, selection: Selection.Idle() })
      : $,

  OpenedCreateDialog: ($) => {
    if (
      !$.model.open ||
      Selection.is("Switching")($.model.selection) ||
      $.props.hideCreate
    )
      return $
    const maybeMemberships = maybeSnapshot($.props.snapshot, $.model.load)
    if (
      Option.isNone(maybeMemberships) ||
      maybeMemberships.value.creationEligibility?.allowed === false
    )
      return $
    return $.evolve({
      open: false,
      creating: true,
      selection: Selection.Idle()
    })
  },

  DismissedCreateDialog: ($) => $.evolve({ creating: false }).run(restoreFocus),

  SelectedOrganization: ($, { organizationId }) => {
    if (!$.model.open || Selection.is("Switching")($.model.selection)) return $
    const maybeMemberships = maybeSnapshot($.props.snapshot, $.model.load)
    if (Option.isNone(maybeMemberships)) return $
    const snapshot = maybeMemberships.value
    const maybeOrganization = Array.findFirst(
      snapshot.organizations,
      ({ id }) => id === organizationId
    )
    if (Option.isNone(maybeOrganization)) return $

    const { routeSlug } = $.props
    if (routeSlug !== undefined) {
      const { slug } = maybeOrganization.value
      if (routeSlug === slug) return $
      return $.evolve({ open: false, selection: Selection.Idle() })
        .emit(OrganizationSwitcherEvent.NavigateToOrganization({ slug }))
        .run(restoreFocus)
    }
    if (snapshot.activeOrganizationId === organizationId) return $

    return $.evolve({ selection: Selection.Switching() })
      .emit(OrganizationSwitcherEvent.SwitchPendingChanged({ pending: true }))
      .run(
        SetActiveOrganization.make({ organizationId }).pipe(
          Command.map((result) => Message.SettledSwitch({ result }))
        )
      )
  },

  SelectedPersonal: ($) => {
    if (
      !$.model.open ||
      Selection.is("Switching")($.model.selection) ||
      typeof $.props.routeSlug !== "string"
    )
      return $
    return $.evolve({ open: false, selection: Selection.Idle() })
      .emit(OrganizationSwitcherEvent.NavigateToOrganization({ slug: null }))
      .run(restoreFocus)
  },

  SettledSwitch: ($, { result }) => {
    if (!Selection.is("Switching")($.model.selection)) return $
    if (!SnapshotResult.is("Loaded")(result)) {
      return $.evolve({
        selection: Selection.Rejected({
          signedOut: SnapshotResult.is("SignedOut")(result)
        })
      }).emit(
        OrganizationSwitcherEvent.SwitchPendingChanged({ pending: false })
      )
    }
    return $.evolve({
      ...idle,
      load: Load.Loaded({ snapshot: result.snapshot })
    })
      .emit(
        OrganizationSwitcherEvent.ActiveOrganizationChanged({
          snapshot: result.snapshot
        })
      )
      .emit(OrganizationSwitcherEvent.SwitchPendingChanged({ pending: false }))
      .run(restoreFocus)
  },

  CreatedOrganization: ($, { snapshot }) =>
    $.evolve({ ...idle, load: Load.Loaded({ snapshot }) })
      .emit(OrganizationSwitcherEvent.OrganizationCreated({ snapshot }))
      .run(restoreFocus),

  RestoredTriggerFocus: ($) => $
})

type MenuParts = Component.Headless.Parts<typeof Menu>
const menuItemClass =
  "flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none data-disabled:opacity-50 data-highlighted:bg-accent data-highlighted:text-accent-foreground"
const createValue = "create"
const personalValue = "personal"
const settingsValue = "settings"
const personalLabel = "Personal"
const memberValue = (id: string) => `organization:${id}`

type SettingsLink = { readonly label: string; readonly href: string }

const switcherSlugPrefix = ({
  slugPrefix,
  organizationOptions
}: OrganizationSwitcherProps) =>
  slugPrefix ?? organizationOptions?.slugPrefix ?? defaultOrganizationSlugPrefix

const switcherSettingsLink = (
  options: OrganizationSwitcherProps,
  active: Organization | undefined
): SettingsLink | undefined => {
  if (options.hideSettings) return undefined
  if (options.routeSlug === null || (!active && options.personalIdentity))
    return { label: "Settings", href: "/settings/account" }
  if (active === undefined) return undefined

  const routes = resolveOrganizationRoutes({
    ...options.organizationOptions,
    slugPrefix: switcherSlugPrefix(options)
  })
  return { label: "Manage", href: routes.href(active.slug, "settings") }
}

const switcherIdentity = Def.fragment(
  (h, label: string, hideSlug: boolean, organization?: Organization) => {
    const slugPrefix = switcherSlugPrefix(h.props)
    return h.span
      .class("flex min-w-0 flex-col")
      .children(
        h.span.class("truncate").children(label),
        !hideSlug &&
          organization?.slug &&
          h.span
            .attr("aria-hidden", "true")
            .class("truncate text-xs/3 font-normal text-muted-foreground")
            .children(`${slugPrefix}${organization.slug}`)
      )
  }
)

const currentIdentity = Def.fragment(
  (
    h,
    key: "trigger" | "summary",
    label: string,
    hideSlug: boolean,
    active?: Organization
  ) => {
    const user = h.props.personalIdentity
    if (!active && user)
      return h.div.class("flex min-w-0 items-center gap-2").children(
        UserAvatar(h, {
          key,
          props: {
            user,
            className: user.image
              ? "after:absolute after:inset-0 after:rounded-full after:border after:border-border after:mix-blend-darken dark:after:mix-blend-lighten"
              : "overflow-visible *:flex *:size-full *:items-center *:justify-center *:rounded-full *:bg-muted after:pointer-events-none after:absolute after:inset-0 after:rounded-full after:border after:border-border after:mix-blend-darken dark:after:mix-blend-lighten"
          }
        }),
        h.span
          .class("truncate text-left text-sm/tight font-medium text-foreground")
          .children(user.name)
      )

    return [
      organizationMark(h, true, active),
      switcherIdentity(h, label, hideSlug, active)
    ] as const
  }
)

const menuTrigger = Def.fragment(
  (
    h,
    menu: MenuParts,
    label: string,
    active: Organization | undefined,
    hideSlug: boolean
  ) => {
    const personal = !active && h.props.personalIdentity !== undefined
    return menu
      .trigger({
        element: h.button.ref(trigger).attrs({
          type: "button",
          "aria-label": `Switch organization: ${label}`
        })
      })
      .class(
        personal
          ? "inline-flex min-w-0 max-w-full items-center justify-center gap-1.5 rounded-lg border border-transparent bg-clip-padding p-2 text-left text-sm font-medium whitespace-nowrap transition-all outline-none select-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-muted dark:hover:bg-muted/50"
          : "inline-flex min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-[10px] border border-transparent px-[7px] py-2 text-left text-sm font-medium whitespace-nowrap outline-none select-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-accent"
      )
      .children(
        currentIdentity(h, "trigger", label, hideSlug, active),
        personal
          ? organizationIcon(h, "chevronsUpDown").class("text-muted-foreground")
          : organizationIcon(h, "chevrons")
      )
  }
)

const choiceHeader = Def.fragment(
  (
    h,
    menu: MenuParts,
    {
      label,
      active,
      hideSlug,
      settings
    }: {
      readonly label: string
      readonly active: Organization | undefined
      readonly hideSlug: boolean
      readonly settings: SettingsLink | undefined
    }
  ) =>
    h.div
      .class("flex items-center justify-between gap-4 p-2 text-sm font-medium")
      .children(
        h.div
          .class("flex min-w-0 items-center gap-2")
          .children(currentIdentity(h, "summary", label, hideSlug, active)),
        settings !== undefined &&
          menu
            .linkItem({
              element: h.a.attr("href", settings.href),
              value: settingsValue,
              closeOnClick: true
            })
            .class(
              buttonVariants({ variant: "outline", size: "sm" }),
              "shrink-0 data-disabled:pointer-events-none data-disabled:opacity-50 data-highlighted:bg-accent data-highlighted:text-accent-foreground"
            )
            .children(
              organizationIcon(h, "settings").class("text-muted-foreground"),
              settings.label
            )
      )
)

const choicePanel = Def.fragment(
  (
    h,
    menu: MenuParts,
    {
      organizations,
      empty,
      selection,
      label,
      active,
      showPersonal,
      hideSlug,
      settings,
      creationEligibility
    }: {
      readonly organizations: readonly Organization[]
      readonly empty: boolean
      readonly selection: typeof Selection.Type
      readonly label: string
      readonly active: Organization | undefined
      readonly showPersonal: boolean
      readonly hideSlug: boolean
      readonly settings: SettingsLink | undefined
      readonly creationEligibility: CreationEligibility | undefined
    }
  ) =>
    menu.positioner(h.div.class("m-0 border-0 bg-transparent p-0")).children(
      menu
        .popup(h.div)
        .class(
          "min-w-64 max-w-[min(20rem,90vw)] rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10"
        )
        .children(
          choiceHeader(h, menu, { label, active, hideSlug, settings }),
          menu.separator(h.div).class("my-1 h-px bg-border"),
          empty &&
            h.p
              .class("px-2 py-1.5 text-sm text-muted-foreground")
              .children("No organizations"),
          showPersonal &&
            menu
              .item({
                element: h.div,
                value: personalValue,
                closeOnClick: false
              })
              .class(menuItemClass)
              .children(personalLabel),
          ...Array.map(organizations, (organization) =>
            menu
              .item({
                element: h.div,
                value: memberValue(organization.id),
                closeOnClick: false
              })
              .class(menuItemClass)
              .children(
                organizationMark(h, true, organization),
                switcherIdentity(h, organization.name, hideSlug, organization)
              )
          ),
          Selection.is("Switching")(selection) &&
            h.p
              .attr("role", "status")
              .class("px-2 py-1.5 text-sm")
              .children("Switching organization…"),
          Selection.is("Rejected")(selection) &&
            h.p
              .attr("role", "alert")
              .class("px-2 py-1.5 text-sm text-destructive")
              .children(
                selection.signedOut
                  ? "Sign in again to switch organizations."
                  : "Could not switch organizations."
              ),
          !h.props.hideCreate &&
            (creationEligibility?.allowed === false
              ? h.p
                  .class("px-2 py-1.5 text-sm text-muted-foreground")
                  .children(creationDenialCopy[creationEligibility.code])
              : [
                  (showPersonal ||
                    Array.isReadonlyArrayNonEmpty(organizations)) &&
                    menu.separator(h.div).class("my-1 h-px bg-border"),
                  menu
                    .item({
                      element: h.div,
                      value: createValue,
                      closeOnClick: false
                    })
                    .class(menuItemClass)
                    .children(organizationIcon(h, "plus"), createLabel)
                ])
        )
    )
)

const switcher = Def.fragment(
  (
    h,
    snapshot: OrganizationSnapshot,
    { creating, open, selection }: typeof Model.Type
  ) => {
    const { routeSlug } = h.props
    const hideSlug =
      h.props.hideSlug ?? h.props.organizationOptions?.hideSlug ?? true
    const { creationEligibility } = snapshot
    const maybeActive = Array.findFirst(
      snapshot.organizations,
      ({ id, slug }) =>
        routeSlug === undefined
          ? id === snapshot.activeOrganizationId
          : slug === routeSlug
    )
    const active = Option.getOrUndefined(maybeActive)
    const label = Option.match(maybeActive, {
      onSome: ({ name }) => name,
      onNone: () =>
        routeSlug === null ? personalLabel : "No active organization"
    })
    const showPersonal = typeof routeSlug === "string"
    const pending = Selection.is("Switching")(selection)
    const otherOrganizations = Array.filter(
      snapshot.organizations,
      ({ id }) => id !== active?.id
    )
    const settings = switcherSettingsLink(h.props, active)
    const items = [
      ...(settings === undefined
        ? []
        : [{ value: settingsValue, label: settings.label, disabled: pending }]),
      ...(showPersonal
        ? [{ value: personalValue, label: personalLabel, disabled: pending }]
        : []),
      ...Array.map(otherOrganizations, ({ id, name }) => ({
        value: memberValue(id),
        label: name,
        disabled: pending
      })),
      ...(h.props.hideCreate || creationEligibility?.allowed === false
        ? []
        : [{ value: createValue, label: createLabel, disabled: pending }])
    ]
    return h.div.class("min-w-0", h.props.className).children(
      Menu(h, {
        key: "organization-menu",
        props: { open, items, align: "end", side: "bottom", sideOffset: 4 },
        onEmit: {
          RequestedOpen: () => Message.OpenedChoices(),
          RequestedClose: () => Message.DismissedChoices(),
          Picked: ({ value }) => {
            if (value === createValue) return Message.OpenedCreateDialog()
            if (value === personalValue) return Message.SelectedPersonal()
            const maybeChoice = Array.findFirst(
              snapshot.organizations,
              ({ id }) => memberValue(id) === value
            )
            return Option.getOrUndefined(
              Option.map(maybeChoice, ({ id }) =>
                Message.SelectedOrganization({ organizationId: id })
              )
            )
          },
          Highlighted: () => undefined,
          RequestedQuery: () => undefined,
          Settled: () => undefined
        },
        view: (menu) =>
          h.div.class("min-w-0").children(
            menuTrigger(h, menu, label, active, hideSlug),
            choicePanel(h, menu, {
              organizations: otherOrganizations,
              empty: Array.isReadonlyArrayEmpty(snapshot.organizations),
              selection,
              label,
              active,
              showPersonal,
              hideSlug,
              settings,
              creationEligibility
            })
          )
      }),
      creating &&
        CreateOrganizationDialog(h, {
          key: "create",
          props: {
            initiallyOpen: true,
            hideTrigger: true,
            ...(creationEligibility !== undefined && { creationEligibility }),
            hideSlug,
            slugPrefix: switcherSlugPrefix(h.props),
            ...(h.props.organizationOptions !== undefined && {
              organizationOptions: h.props.organizationOptions
            })
          },
          onEmit: {
            OrganizationCreated: ({ snapshot: nextSnapshot }) =>
              Message.CreatedOrganization({ snapshot: nextSnapshot }),
            DialogDismissed: () => Message.DismissedCreateDialog()
          }
        })
    )
  }
)

const view = Def.view((h, model) =>
  Option.match(maybeSnapshot(h.props.snapshot, model.load), {
    onSome: (snapshot) => {
      const profile = h.props.profileOverride
      const nextSnapshot =
        profile === undefined
          ? snapshot
          : {
              ...snapshot,
              organizations: Array.map(snapshot.organizations, (organization) =>
                organization.id === profile.id ? profile : organization
              )
            }
      return switcher(h, nextSnapshot, model)
    },
    onNone: () =>
      h.div.class(h.props.className).children(
        Load.is("Loading")(model.load) &&
          h.div
            .attrs({ role: "status", "aria-label": "Loading organizations…" })
            .children(membershipSkeleton(h)),
        Load.is("Unavailable")(model.load) &&
          h.div.class("flex items-center gap-2").children(
            h.p
              .attr("role", "alert")
              .class("text-sm text-destructive")
              .children(
                model.load.signedOut
                  ? "Sign in again to view organizations."
                  : "Could not load organizations."
              ),
            !model.load.signedOut &&
              h.button
                .attr("type", "button")
                .class(buttonVariants({ variant: "outline", size: "sm" }))
                .on("click", Message.RetriedRead())
                .children("Try again")
          )
      )
  })
)

export const OrganizationSwitcher = Def.make({ init, update, view })
