import { Array, Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { card, cardContent } from "../../ui/card"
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

const ActionError = UiSchema.TaggedEnum({
  NoLongerAvailable: {},
  CouldNotResolve: {}
})
type ActionFailure = typeof ActionError.Type

const Resolution = UiSchema.TaggedEnum({
  Idle: {},
  Pending: { request: RecipientReceiptSchema },
  Failed: { error: ActionError }
})

const RowSchema = Schema.Struct({
  invitation: RecipientInvitationSchema,
  resolution: Resolution
})
type Row = typeof RowSchema.Type

const Phase = UiSchema.TaggedEnum({
  Loading: {},
  SignedOut: {},
  VerificationRequired: {},
  Unavailable: {},
  Ready: { rows: Schema.Array(RowSchema) }
})

const Message = UiSchema.TaggedEnum({
  RetriedRead: {},
  SettledRead: { result: RecipientListResult },
  RequestedResolution: { request: RecipientReceiptSchema },
  SettledResolution: {
    request: RecipientReceiptSchema,
    result: RecipientActionResult
  }
})

export const UserInvitationsEvent = UiSchema.TaggedEnum({
  Accepted: { invitationId: Schema.String }
})

const Localization = Schema.Struct({
  ...recipientLocalizationFields,
  invitations: Schema.optionalKey(Schema.String),
  noInvitations: Schema.optionalKey(Schema.String),
  userInvitationsEmptyDescription: Schema.optionalKey(Schema.String),
  verifyEmailToViewInvitations: Schema.optionalKey(Schema.String),
  verifyEmailToViewInvitationsDescription: Schema.optionalKey(Schema.String)
})

const props = Schema.Struct({
  verificationRequired: Schema.optionalKey(Schema.Boolean),
  className: Schema.optionalKey(Schema.String),
  roles: Schema.optionalKey(RecipientRoleLabels),
  localization: Schema.optionalKey(Localization)
})
export type UserInvitationsProps = typeof props.Type

const Def = Html.component({
  name: "UserInvitations",
  props,
  model: Phase,
  message: Message,
  events: UserInvitationsEvent,
  restore: false
})

const read = ReadRecipientInvitations.make().pipe(
  Command.map((result) => Message.SettledRead({ result }))
)

const init = Def.init(($) =>
  $.props.verificationRequired === true
    ? $.set(Phase.VerificationRequired())
    : $.set(Phase.Loading()).run(read)
)

const update = Def.update({
  RetriedRead: ($) =>
    Phase.is("Unavailable")($.model) ? $.set(Phase.Loading()).run(read) : $,

  SettledRead: ($, { result }) => {
    if (!Phase.is("Loading")($.model)) {
      return $
    }
    return $.set(
      RecipientListResult.match(result, {
        Loaded: ({ invitations }) =>
          Phase.Ready({
            rows: Array.map(invitations, (invitation) => ({
              invitation,
              resolution: Resolution.Idle()
            }))
          }),
        SignedOut: () => Phase.SignedOut(),
        VerificationRequired: () => Phase.VerificationRequired(),
        Unavailable: () => Phase.Unavailable()
      })
    )
  },

  RequestedResolution: ($, { request }) => {
    if (!Phase.is("Ready")($.model)) {
      return $
    }
    const maybeRow = Array.findFirst(
      $.model.rows,
      ({ invitation }) => invitation.id === request.invitationId
    )
    if (
      Option.isNone(maybeRow) ||
      Resolution.is("Pending")(maybeRow.value.resolution)
    ) {
      return $
    }

    const nextRows = Array.map($.model.rows, (row) =>
      row.invitation.id === request.invitationId
        ? { ...row, resolution: Resolution.Pending({ request }) }
        : row
    )
    return $.set(Phase.Ready({ rows: nextRows })).run(
      ResolveRecipientInvitation.make(request).pipe(
        Command.map((result) => Message.SettledResolution({ request, result }))
      )
    )
  },

  SettledResolution: ($, { request, result }) => {
    if (
      !Phase.is("Ready")($.model) ||
      !Array.some(
        $.model.rows,
        ({ resolution }) =>
          Resolution.is("Pending")(resolution) &&
          resolution.request.invitationId === request.invitationId &&
          resolution.request.action === request.action
      )
    ) {
      return $
    }
    const { rows } = $.model
    const failed = (error: ActionFailure) =>
      $.set(
        Phase.Ready({
          rows: Array.map(rows, (row) =>
            row.invitation.id === request.invitationId
              ? { ...row, resolution: Resolution.Failed({ error }) }
              : row
          )
        })
      )

    return RecipientActionResult.match(result, {
      Confirmed: ({ receipt }) => {
        if (
          receipt.invitationId !== request.invitationId ||
          receipt.action !== request.action
        ) {
          return failed(ActionError.CouldNotResolve())
        }
        const nextRows = Array.filter(
          rows,
          ({ invitation }) => invitation.id !== receipt.invitationId
        )
        const resolved = $.set(Phase.Ready({ rows: nextRows }))
        return receipt.action === "accept"
          ? resolved.emit(
              UserInvitationsEvent.Accepted({
                invitationId: receipt.invitationId
              })
            )
          : resolved
      },

      SignedOut: () => $.set(Phase.SignedOut()),

      VerificationRequired: () => $.set(Phase.VerificationRequired()),

      NotFound: () => failed(ActionError.NoLongerAvailable()),

      InvitationUnavailable: () => failed(ActionError.NoLongerAvailable()),

      InvalidInput: () => failed(ActionError.CouldNotResolve()),

      Unavailable: () => failed(ActionError.CouldNotResolve())
    })
  }
})

const iconPaths = {
  clock: "M12 8v4l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z",
  check: "m20 6-11 11-5-5",
  close: "m6 6 12 12M18 6 6 18",
  send: "m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13",
  mail: "M22 10.5V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h12.5",
  spinner: "M21 12a9 9 0 1 1-6.219-8.56"
}

const icon = Def.fragment((h, name: keyof typeof iconPaths) =>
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
    .class(
      name === "check" ? "size-3.5" : "size-4",
      "shrink-0",
      name === "spinner" && "animate-spin"
    )
    .children(
      h.path.attr("d", iconPaths[name]),
      name === "mail" && [
        h.path.attr("d", "m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"),
        h.path.attr("d", "M20 14v4"),
        h.path.attr("d", "M20 22v.01")
      ]
    )
)

const empty = Def.fragment((h, verificationRequired: boolean) =>
  h.div
    .class("flex flex-col items-center gap-4 p-6 text-center text-balance")
    .children(
      h.div
        .class("flex max-w-sm flex-col items-center gap-2")
        .children(
          h.div
            .class(
              "mb-2 grid size-8 shrink-0 place-items-center rounded-lg bg-muted"
            )
            .children(icon(h, verificationRequired ? "mail" : "send")),
          h.h3
            .class("font-heading text-sm font-medium tracking-tight")
            .children(
              verificationRequired
                ? (h.props.localization?.verifyEmailToViewInvitations ??
                    "Verify your email to view invitations")
                : (h.props.localization?.noInvitations ?? "No invitations")
            ),
          h.p
            .class("text-sm/relaxed text-muted-foreground")
            .children(
              verificationRequired
                ? (h.props.localization
                    ?.verifyEmailToViewInvitationsDescription ??
                    "For your security, invitations are available after you verify your email address.")
                : (h.props.localization?.userInvitationsEmptyDescription ??
                    "Invitations to join an organization will show up here.")
            )
        )
    )
)

const rowClass =
  "flex w-full flex-wrap items-center gap-2.5 rounded-lg border border-transparent px-3 py-2.5 text-sm"

const loading = Def.fragment((h) =>
  h.div
    .attr("role", "status")
    .class(rowClass)
    .children(
      h.span.class("sr-only").children("Loading invitations…"),
      h.div
        .attr("aria-hidden", "true")
        .class("flex w-full animate-pulse items-center gap-2.5")
        .children(
          h.div.class("size-10 shrink-0 rounded-md bg-muted"),
          h.div
            .class("flex flex-col gap-1")
            .children(
              h.span.class("h-4 w-40 rounded-md bg-muted"),
              h.span.class("h-3 w-28 rounded-md bg-muted")
            )
        )
    )
)

const outlineButton =
  "inline-flex shrink-0 items-center justify-center border border-border bg-background bg-clip-padding font-medium whitespace-nowrap transition-all outline-none select-none hover:bg-muted hover:text-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:translate-y-px disabled:pointer-events-none disabled:opacity-50 dark:border-input dark:bg-input/30 dark:hover:bg-input/50 [&_svg]:pointer-events-none"

const smallButton =
  "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem]"

const actions = Def.fragment((h, { invitation, resolution }: Row) => {
  const pending = Resolution.is("Pending")(resolution)
  const isPending = (action: RecipientAction) =>
    pending && resolution.request.action === action
  const request = (action: RecipientAction) =>
    Message.RequestedResolution({
      request: { action, invitationId: invitation.id }
    })

  return h.div.class("ml-auto flex shrink-0 items-center gap-2").children(
    h.button
      .attrs({
        type: "button",
        disabled: pending ? "" : undefined,
        "aria-busy": isPending("accept") ? "true" : undefined
      })
      .class(outlineButton, smallButton)
      .on("click", request("accept"))
      .children(
        icon(h, isPending("accept") ? "spinner" : "check"),
        h.props.localization?.accept ?? "Accept"
      ),
    h.button
      .attrs({
        type: "button",
        disabled: pending ? "" : undefined,
        "aria-label":
          h.props.localization?.rejectInvitation ?? "Reject invitation",
        "aria-busy": isPending("reject") ? "true" : undefined
      })
      .class(outlineButton, "size-8 rounded-lg text-sm text-destructive")
      .on("click", request("reject"))
      .children(icon(h, isPending("reject") ? "spinner" : "close"))
  )
})

const invitationRow = Def.fragment((h, row: Row) => {
  const { invitation, resolution } = row
  const { createdAt } = invitation

  return h.li
    .key(invitation.id)
    .class("border-b last:border-b-0")
    .children(
      h.div.class(rowClass).children(
        h.span.class("mt-0.5 self-start").children(icon(h, "clock")),
        h.div.class("flex min-w-0 flex-1 flex-col gap-1").children(
          h.div
            .class(
              "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-medium"
            )
            .children(
              h.span
                .class("wrap-anywhere")
                .children(invitation.organizationName),
              h.span
                .class(
                  "inline-flex h-5 shrink-0 items-center rounded-full bg-secondary px-2 text-xs font-medium text-secondary-foreground"
                )
                .children(recipientRoleLabel(invitation.role, h.props))
            ),
          h.time
            .attr("datetime", createdAt)
            .class("leading-normal text-muted-foreground")
            .children(
              new Date(createdAt).toLocaleString(undefined, {
                dateStyle: "medium",
                timeStyle: "short"
              })
            )
        ),
        actions(h, row)
      ),
      Resolution.is("Failed")(resolution) &&
        h.p
          .attr("role", "alert")
          .class("px-3 pb-2.5 text-sm text-destructive")
          .children(
            ActionError.match(resolution.error, {
              NoLongerAvailable: () =>
                "This invitation is no longer available.",
              CouldNotResolve: () => "Could not respond to the invitation."
            })
          )
    )
})

const content = Def.fragment((h, phase: typeof Phase.Type) =>
  Phase.match(phase, {
    Loading: () => loading(h),
    SignedOut: () =>
      h.p
        .attr("role", "alert")
        .class("p-4 text-destructive")
        .children("Sign in again to view invitations."),
    VerificationRequired: () => empty(h, true),
    Unavailable: () =>
      h.div
        .class("flex flex-wrap items-center gap-3 p-4")
        .children(
          h.p
            .attr("role", "alert")
            .class("text-destructive")
            .children("Could not load invitations."),
          h.button
            .attr("type", "button")
            .class(outlineButton, smallButton)
            .on("click", Message.RetriedRead())
            .children("Try again")
        ),
    Ready: ({ rows }) =>
      Array.isReadonlyArrayEmpty(rows)
        ? empty(h, false)
        : h.ul
            .class("m-0 list-none p-0")
            .children(...Array.map(rows, (row) => invitationRow(h, row)))
  })
)

const view = Def.view((h, model) =>
  h.section
    .attr("aria-labelledby", h.id("title"))
    .class("flex w-full flex-col gap-3", h.props.className)
    .children(
      h.h2
        .id(h.id("title"))
        .class("truncate text-sm font-semibold")
        .children(h.props.localization?.invitations ?? "Invitations"),
      card(h, { className: "data-[slot=card]:py-0" }).children(
        cardContent(h)
          .class("data-[slot=card-content]:px-0")
          .children(content(h, model))
      )
    )
)

export const UserInvitations = Def.make({ init, update, view })
