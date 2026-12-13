import { resolveOrganizationRoutes } from "../../../organization-route-config"
import { Array, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { card, cardContent } from "../../ui/card"
import {
  defaultOrganizationSlugPrefix,
  organizationPageHref,
  type Organization,
  type OrganizationSnapshot,
  OrganizationSnapshotSchema,
  ReadOrganizations,
  SnapshotResult
} from "./commands"
import {
  CreateOrganizationDialog,
  CreateOrganizationDialogEvent,
  creationOptionsFields
} from "./create-organization-dialog"
import {
  description,
  membershipSkeleton,
  organizationIcon,
  organizationMark,
  organizationsLabel
} from "./presentation"

const Phase = UiSchema.TaggedEnum({
  Loading: {},
  Unavailable: { signedOut: Schema.Boolean },
  Ready: { snapshot: OrganizationSnapshotSchema }
})
const Message = UiSchema.TaggedEnum({
  RetriedRead: {},
  SettledRead: { result: SnapshotResult },
  ReceivedSnapshot: { snapshot: OrganizationSnapshotSchema }
})

export const OrganizationsEvent = UiSchema.TaggedEnum({
  OrganizationCreated: { snapshot: OrganizationSnapshotSchema }
})

const props = Schema.Struct({
  ...creationOptionsFields,
  className: Schema.optionalKey(Schema.String),
  snapshot: Schema.optionalKey(OrganizationSnapshotSchema),
  createDisabled: Schema.optionalKey(Schema.Boolean),
  slugPrefix: Schema.optionalKey(Schema.String),
  settingsSegment: Schema.optionalKey(Schema.String)
})
export type OrganizationsProps = typeof props.Type

const Def = Html.component({
  name: "Organizations",
  props,
  model: Phase,
  message: Message,
  events: OrganizationsEvent,
  restore: false
})

const read = ReadOrganizations.make().pipe(
  Command.map((result) => Message.SettledRead({ result }))
)
const receive = ({ snapshot }: { readonly snapshot: OrganizationSnapshot }) =>
  Message.ReceivedSnapshot({ snapshot })
const init = Def.init(($) =>
  $.props.snapshot === undefined
    ? $.set(Phase.Loading()).run(read)
    : $.set(Phase.Ready({ snapshot: $.props.snapshot }))
)
const update = Def.update({
  RetriedRead: ($) =>
    Phase.is("Unavailable")($.model) ? $.set(Phase.Loading()).run(read) : $,

  SettledRead: ($, { result }) => {
    if (!Phase.is("Loading")($.model)) return $
    if (SnapshotResult.is("Loaded")(result))
      return $.set(Phase.Ready({ snapshot: result.snapshot }))
    return $.set(
      Phase.Unavailable({ signedOut: SnapshotResult.is("SignedOut")(result) })
    )
  },

  ReceivedSnapshot: ($, { snapshot }) =>
    $.set(Phase.Ready({ snapshot })).emit(
      OrganizationsEvent.OrganizationCreated({ snapshot })
    )
})

export { organizationsSettingsPath } from "../../../organization-route-config"
export const organizationSettingsHref = (
  slug: string,
  slugPrefix = defaultOrganizationSlugPrefix
) => organizationPageHref(slug, { page: "settings", slugPrefix })

const createDialogProps = ({
  hideSlug,
  organizationOptions,
  slugPrefix
}: OrganizationsProps) => ({
  ...(hideSlug === undefined ? {} : { hideSlug }),
  ...(organizationOptions === undefined ? {} : { organizationOptions }),
  ...(slugPrefix === undefined ? {} : { slugPrefix })
})

const empty = Def.fragment((h, snapshot: OrganizationSnapshot) =>
  h.div
    .class("flex flex-col items-center gap-4 p-6 text-center text-balance")
    .children(
      h.div
        .class("flex max-w-sm flex-col items-center gap-2")
        .children(
          h.div
            .class(
              "mb-2 grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-foreground"
            )
            .children(organizationIcon(h, "briefcase")),
          h.h3
            .class("font-heading text-sm font-medium tracking-tight")
            .children("No organizations"),
          h.p
            .class("text-sm/relaxed text-muted-foreground")
            .children(
              snapshot.creationEligibility?.allowed === false
                ? "Organizations you belong to will appear here."
                : description
            )
        ),
      snapshot.creationEligibility?.allowed !== false &&
        CreateOrganizationDialog(h, {
          key: "create-empty",
          props: {
            disabled: h.props.createDisabled === true,
            ...createDialogProps(h.props)
          },
          onEmit: (event) =>
            CreateOrganizationDialogEvent.is("OrganizationCreated")(event)
              ? receive(event)
              : undefined
        })
    )
)

const membership = Def.fragment((h, organization: Organization) => {
  const slugPrefix = h.props.slugPrefix ?? defaultOrganizationSlugPrefix
  const hideSlug =
    h.props.hideSlug ?? h.props.organizationOptions?.hideSlug ?? false
  return h.li
    .key(organization.id)
    .class("flex items-center gap-3 border-b p-4 last:border-b-0")
    .children(
      organizationMark(h, false, organization),
      h.div
        .class("grid min-w-0 flex-1 gap-1")
        .children(
          h.p.class("truncate text-sm font-medium").children(organization.name),
          !hideSlug &&
            h.p
              .class("truncate text-xs text-muted-foreground")
              .children(`${slugPrefix}${organization.slug}`)
        ),
      h.a
        .attrs({
          href: resolveOrganizationRoutes({
            slugPrefix,
            ...(h.props.settingsSegment === undefined
              ? {}
              : {
                  viewPaths: {
                    organization: { settings: h.props.settingsSegment }
                  }
                })
          }).href(organization.slug, "settings"),
          "aria-label": `Manage ${organization.name}`
        })
        .class(buttonVariants({ variant: "outline", size: "sm" }))
        .children(organizationIcon(h, "settings"), "Manage")
    )
})

const membershipContent = Def.fragment((h, phase: typeof Phase.Type) =>
  Phase.match(phase, {
    Loading: () =>
      h.div
        .attr("role", "status")
        .class("p-4")
        .children(
          membershipSkeleton(h),
          h.span.class("sr-only").children("Loading organizations…")
        ),
    Unavailable: ({ signedOut }) =>
      h.div.class("flex flex-wrap items-center gap-3 p-4").children(
        h.p
          .attr("role", "alert")
          .class("text-sm text-destructive")
          .children(
            signedOut
              ? "Sign in again to view organizations."
              : "Could not load organizations."
          ),
        !signedOut &&
          h.button
            .attr("type", "button")
            .class(buttonVariants({ variant: "outline", size: "sm" }))
            .on("click", Message.RetriedRead())
            .children("Try again")
      ),
    Ready: ({ snapshot }) =>
      Array.isReadonlyArrayEmpty(snapshot.organizations)
        ? empty(h, snapshot)
        : h.ul
            .class("m-0 list-none p-0")
            .children(
              ...Array.map(snapshot.organizations, (organization) =>
                membership(h, organization)
              )
            )
  })
)

const view = Def.view((h, model) => {
  const phase =
    h.props.snapshot === undefined
      ? model
      : Phase.Ready({ snapshot: h.props.snapshot })
  const eligibility = Phase.is("Ready")(phase)
    ? phase.snapshot.creationEligibility
    : undefined
  return h.section
    .attr("aria-labelledby", h.id("title"))
    .class("flex w-full flex-col gap-3", h.props.className)
    .children(
      h.div
        .class(
          "flex items-end justify-between gap-3",
          eligibility?.allowed === false && "flex-wrap"
        )
        .children(
          h.h2
            .id(h.id("title"))
            .class("truncate text-sm font-semibold")
            .children(organizationsLabel),
          CreateOrganizationDialog(h, {
            key: "create",
            props: {
              disabled:
                !Phase.is("Ready")(phase) || h.props.createDisabled === true,
              ...(eligibility !== undefined && {
                creationEligibility: eligibility
              }),
              ...createDialogProps(h.props)
            },
            onEmit: (event) =>
              CreateOrganizationDialogEvent.is("OrganizationCreated")(event)
                ? receive(event)
                : undefined
          })
        ),
      card(h)
        .class("data-[slot=card]:py-0")
        .children(
          cardContent(h)
            .class("data-[slot=card-content]:px-0")
            .children(membershipContent(h, phase))
        )
    )
})

export const Organizations = Def.make({ init, update, view })
