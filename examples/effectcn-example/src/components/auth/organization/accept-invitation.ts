import { Array, Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { UserAvatar, UserIdentity } from "../../user/user-avatar"
import { card, cardContent, cardFooter, cardHeader } from "../../ui/card"
import {
  ReadRecipientInvitations,
  type RecipientAction,
  RecipientActionResult,
  RecipientInvitationSchema,
  RecipientListResult,
  recipientLocalizationFields,
  RecipientReceiptSchema,
  recipientRoleLabel,
  RecipientRoleLabels,
  ResolveRecipientInvitation
} from "./recipient-commands"

const Phase = UiSchema.TaggedEnum({
  Loading: {},
  SignedOut: {},
  VerificationRequired: {},
  NotAvailable: {},
  ReadFailed: {},
  Ready: {
    invitation: RecipientInvitationSchema,
    couldNotResolve: Schema.Boolean
  },
  Pending: {
    invitation: RecipientInvitationSchema,
    request: RecipientReceiptSchema
  },
  Resolved: { receipt: RecipientReceiptSchema }
})

const Message = UiSchema.TaggedEnum({
  SettledRead: { result: RecipientListResult },
  ClickedReturn: {},
  ChoseResolution: { action: RecipientReceiptSchema.fields.action },
  SettledResolution: {
    request: RecipientReceiptSchema,
    result: RecipientActionResult
  }
})

const Localization = Schema.Struct({
  ...recipientLocalizationFields,
  acceptInvitationTitle: Schema.optionalKey(Schema.String),
  acceptInvitationDescription: Schema.optionalKey(Schema.String),
  invitationUnavailable: Schema.optionalKey(Schema.String),
  invitationUnavailableDescription: Schema.optionalKey(Schema.String),
  return: Schema.optionalKey(Schema.String),
  role: Schema.optionalKey(Schema.String)
})

const props = Schema.Struct({
  invitationId: Schema.String,
  className: Schema.optionalKey(Schema.String),
  viewer: Schema.optionalKey(UserIdentity),
  roles: Schema.optionalKey(RecipientRoleLabels),
  localization: Schema.optionalKey(Localization)
})
export type AcceptInvitationProps = typeof props.Type

export const AcceptInvitationEvent = UiSchema.TaggedEnum({
  Accepted: { invitationId: Schema.String },
  Rejected: { invitationId: Schema.String },
  Returned: {}
})

const Def = Html.component({
  name: "AcceptInvitation",
  props,
  model: Phase,
  message: Message,
  events: AcceptInvitationEvent,
  restore: false
})

const invitationIdPattern = /^[\w-]{1,128}$/u

const init = Def.init(($) =>
  invitationIdPattern.test($.props.invitationId)
    ? $.set(Phase.Loading()).run(
        ReadRecipientInvitations.make().pipe(
          Command.map((result) => Message.SettledRead({ result }))
        )
      )
    : $.set(Phase.NotAvailable())
)

const update = Def.update({
  SettledRead: ($, { result }) => {
    const { invitationId } = $.props
    if (
      !Phase.is("Loading")($.model) ||
      !invitationIdPattern.test(invitationId)
    ) {
      return $
    }
    return $.set(
      RecipientListResult.match(result, {
        Loaded: ({ invitations }) =>
          Option.match(
            Array.findFirst(invitations, ({ id }) => id === invitationId),
            {
              onNone: () => Phase.NotAvailable(),
              onSome: (invitation) =>
                Phase.Ready({ invitation, couldNotResolve: false })
            }
          ),
        SignedOut: () => Phase.SignedOut(),
        VerificationRequired: () => Phase.VerificationRequired(),
        Unavailable: () => Phase.ReadFailed()
      })
    )
  },

  ClickedReturn: ($) =>
    Phase.is("NotAvailable")($.model)
      ? $.emit(AcceptInvitationEvent.Returned())
      : $,

  ChoseResolution: ($, { action }) => {
    if (
      !Phase.is("Ready")($.model) ||
      $.model.invitation.id !== $.props.invitationId
    ) {
      return $
    }
    const { invitation } = $.model
    const request = { action, invitationId: invitation.id }
    return $.set(Phase.Pending({ invitation, request })).run(
      ResolveRecipientInvitation.make(request).pipe(
        Command.map((result) => Message.SettledResolution({ request, result }))
      )
    )
  },

  SettledResolution: ($, { request, result }) => {
    if (
      !Phase.is("Pending")($.model) ||
      request.invitationId !== $.props.invitationId ||
      request.invitationId !== $.model.request.invitationId ||
      request.action !== $.model.request.action
    ) {
      return $
    }
    const { invitation } = $.model
    const failed = () =>
      $.set(Phase.Ready({ invitation, couldNotResolve: true }))
    return RecipientActionResult.match(result, {
      Confirmed: ({ receipt }) => {
        const { invitationId, action } = receipt
        if (
          invitationId !== request.invitationId ||
          action !== request.action
        ) {
          return failed()
        }
        return $.set(Phase.Resolved({ receipt })).emit(
          action === "accept"
            ? AcceptInvitationEvent.Accepted({ invitationId })
            : AcceptInvitationEvent.Rejected({ invitationId })
        )
      },
      SignedOut: () => $.set(Phase.SignedOut()),
      VerificationRequired: () => $.set(Phase.VerificationRequired()),
      NotFound: () => $.set(Phase.NotAvailable()),
      InvitationUnavailable: () => $.set(Phase.NotAvailable()),
      InvalidInput: failed,
      Unavailable: failed
    })
  }
})

const notice = Def.fragment((h, role: "alert" | "status", text: string) =>
  h.p.attr("role", role).class("text-sm text-muted-foreground").children(text)
)

const unavailableText =
  "This invitation is invalid, expired, or has already been handled."
const unavailableNotice = Def.fragment((h) =>
  notice(
    h,
    "alert",
    h.props.localization?.invitationUnavailableDescription ?? unavailableText
  )
)

const defaultDescription =
  "You've been invited to join {{organization}} as {{role}}."
const defaultTitle = "Organization invitation"

const invitationDescription = (
  template: string,
  values: { readonly organization: string; readonly role: string }
) =>
  // A single callback pass keeps tokens and $ sequences in inserted text literal.
  template.replaceAll(/\{\{organization\}\}|\{\{role\}\}/gu, (token) =>
    token === "{{organization}}" ? values.organization : values.role
  )

const invitationPanel = Def.fragment((h) =>
  cardContent(h).class("px-4 pb-6 sm:px-6")
)

const panelBody = Def.fragment((h) =>
  h.div.class("grid gap-5 rounded-lg bg-muted/50 p-5")
)

const invitationFooter = Def.fragment((h) =>
  cardFooter(h).class("grid grid-cols-2 gap-3 p-4 sm:p-6")
)

const invitationButtonClass =
  "h-11 w-full rounded-lg bg-clip-padding px-2.5 text-sm leading-5 outline-none " +
  "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 forced-colors:focus-visible:outline-2"

const invitationSpinner = Def.fragment((h) =>
  h.svg
    .attrs({
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "aria-hidden": "true"
    })
    .class("size-4! motion-safe:animate-spin")
    .children(h.path.attr("d", "M21 12a9 9 0 1 1-6.219-8.56"))
)

const skeleton = Def.fragment((h, className: string) =>
  h.span
    .attrs({ "data-slot": "skeleton", "aria-hidden": "true" })
    .class("block bg-muted motion-safe:animate-pulse", className)
)

const viewerDetails = Def.fragment((h, viewer: typeof UserIdentity.Type) =>
  h.div.class("flex min-w-0 items-center gap-3").children(
    UserAvatar(h, {
      props: {
        user: viewer,
        className:
          "overflow-visible select-none after:absolute after:inset-0 after:rounded-full after:border after:border-border after:mix-blend-darken dark:after:mix-blend-lighten " +
          "[&>img]:rounded-full [&>span[role=img]]:flex [&>span[role=img]]:size-full [&>span[role=img]]:items-center [&>span[role=img]]:justify-center [&>span[role=img]]:rounded-full [&>span[role=img]]:bg-muted"
      }
    }),
    h.div
      .class("grid min-w-0 gap-0.5")
      .children(
        h.p
          .class("wrap-anywhere text-sm font-medium")
          .children(viewer.name || viewer.email || ""),
        viewer.name &&
          viewer.email &&
          h.p
            .class("break-all text-sm text-muted-foreground")
            .children(viewer.email)
      )
  )
)

const loading = Def.fragment((h) =>
  h.div
    .class("contents")
    .children(
      h.p
        .attr("role", "status")
        .class("sr-only")
        .children("Loading invitation…"),
      invitationPanel(h).children(
        panelBody(h).children(
          skeleton(h, "h-10 w-full rounded-md"),
          h.props.viewer
            ? viewerDetails(h, h.props.viewer)
            : h.div
                .class("flex min-w-0 items-center gap-3")
                .children(
                  skeleton(h, "size-8 shrink-0 rounded-full"),
                  skeleton(h, "h-4 w-40 max-w-full rounded-md")
                )
        )
      ),
      invitationFooter(h).children(
        skeleton(h, "h-11 w-full rounded-md"),
        skeleton(h, "h-11 w-full rounded-md")
      )
    )
)

const unavailable = Def.fragment((h) =>
  h.div.class("contents").children(
    invitationPanel(h).children(
      panelBody(h).children(
        unavailableNotice(h).class("leading-normal nth-last-2:-mt-1"),
        h.props.viewer && viewerDetails(h, h.props.viewer)
      )
    ),
    invitationFooter(h).children(
      h.button
        .attr("type", "button")
        .class(buttonVariants({ class: `${invitationButtonClass} col-span-2` }))
        .on("click", Message.ClickedReturn())
        .children(h.props.localization?.return ?? "Return")
    )
  )
)

const invitationDetails = Def.fragment(
  (h, phase: Extract<typeof Phase.Type, { _tag: "Ready" | "Pending" }>) => {
    const { invitation } = phase
    if (invitation.id !== h.props.invitationId) {
      return unavailableNotice(h)
    }
    const pending = Phase.is("Pending")(phase)
    const actionButton = (action: RecipientAction, label: string) => {
      const busy = pending && phase.request.action === action
      return h.button
        .attrs({
          type: "button",
          disabled: pending ? "" : undefined,
          "data-disabled": pending ? "" : undefined,
          "data-loading": busy ? "" : undefined,
          "aria-busy": busy ? "true" : undefined
        })
        .class(
          buttonVariants({
            variant: action === "accept" ? "default" : "secondary",
            class: `${invitationButtonClass} data-[loading]:before:content-none`
          })
        )
        .on("click", Message.ChoseResolution({ action }))
        .children(busy && invitationSpinner(h), label)
    }

    const { localization, viewer } = h.props
    const role = recipientRoleLabel(invitation.role, h.props)
    return h.div
      .class("contents")
      .children(
        invitationPanel(h).children(
          panelBody(h).children(
            h.p
              .class(
                "wrap-anywhere text-sm leading-normal text-muted-foreground"
              )
              .children(
                invitationDescription(
                  localization?.acceptInvitationDescription ??
                    defaultDescription,
                  { organization: invitation.organizationName, role }
                )
              ),
            h.dl
              .class("grid gap-1")
              .children(
                h.dt
                  .class("text-sm text-muted-foreground")
                  .children(localization?.role ?? "Role"),
                h.dd.class("text-base font-medium").children(role)
              ),
            viewer && viewerDetails(h, viewer),
            Phase.is("Ready")(phase) &&
              phase.couldNotResolve &&
              notice(h, "alert", "Could not respond to the invitation.")
          )
        ),
        invitationFooter(h).children(
          actionButton(
            "reject",
            localization?.rejectInvitation ?? "Reject invitation"
          ),
          actionButton("accept", localization?.accept ?? "Accept")
        )
      )
  }
)

const content = Def.fragment((h, phase: typeof Phase.Type) =>
  Phase.match(phase, {
    Loading: () => loading(h),
    SignedOut: () => notice(h, "alert", "Sign in to view this invitation."),
    VerificationRequired: () =>
      notice(h, "alert", "Verify your email to view this invitation."),
    NotAvailable: () => unavailable(h),
    ReadFailed: () => notice(h, "alert", "Could not load the invitation."),
    Ready: (ready) => invitationDetails(h, ready),
    Pending: (pending) => invitationDetails(h, pending),
    Resolved: ({ receipt }) =>
      receipt.invitationId === h.props.invitationId
        ? notice(
            h,
            "status",
            receipt.action === "accept"
              ? "Invitation accepted."
              : "Invitation rejected."
          )
        : unavailableNotice(h)
  })
)

const invitationTitle = Def.fragment((h, phase: typeof Phase.Type) => {
  if (Phase.is("Loading")(phase)) {
    return h.span.children(
      h.span.class("sr-only").children("Loading organization invitation"),
      skeleton(h, "h-6 w-48 rounded-md")
    )
  }
  if (Phase.is("NotAvailable")(phase)) {
    return (
      h.props.localization?.invitationUnavailable ?? "Invitation unavailable"
    )
  }
  if (
    (Phase.is("Ready")(phase) || Phase.is("Pending")(phase)) &&
    phase.invitation.id === h.props.invitationId
  ) {
    return phase.invitation.organizationName
  }
  return h.props.localization?.acceptInvitationTitle ?? defaultTitle
})

const view = Def.view((h, model) =>
  card(h, { className: "mx-auto w-full max-w-lg gap-0! overflow-hidden p-0!" })
    .attr("aria-labelledby", h.id("title"))
    .class(h.props.className)
    .children(
      cardHeader(h)
        .class("grid justify-items-center gap-5 p-6! text-center")
        .children(
          h.div
            .class(
              "flex size-16 items-center justify-center rounded-full bg-muted/50"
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
                .class("size-7")
                .children(
                  h.path.attr("d", "M12 12h.01"),
                  h.path.attr("d", "M16 6V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"),
                  h.path.attr("d", "M22 13a18.15 18.15 0 0 1-20 0"),
                  h.rect.attrs({
                    width: "20",
                    height: "14",
                    x: "2",
                    y: "6",
                    rx: "2"
                  })
                )
            ),
          h.div
            .class("grid min-w-0 max-w-full gap-1")
            .children(
              h.h1
                .id(h.id("title"))
                .class("wrap-anywhere text-xl font-semibold")
                .children(invitationTitle(h, model)),
              h.p
                .class("text-sm text-muted-foreground")
                .children(
                  h.props.localization?.acceptInvitationTitle ?? defaultTitle
                )
            )
        ),
      content(h, model)
    )
)

export const AcceptInvitation = Def.make({ init, update, view })
