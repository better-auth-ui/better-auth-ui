import { Array, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { invitationRoleLabelsField } from "./invite-member-dialog"
import {
  matchesMemberRemovalTarget,
  MemberRemovalRead,
  MemberRemovalReceipt,
  MemberRemovalResult,
  MemberRemovalTarget,
  ReadMemberRemoval,
  RemoveOrganizationMember
} from "./member-removal-commands"

export const memberRemovalCopy = {
  action: "Remove member",
  warning:
    "Are you sure you want to remove this member from the organization? They will lose access immediately.",
  success: "Member removed",
  denied: "You cannot remove this member.",
  unconfirmed: "Could not confirm member removal."
}
const props = Schema.Struct({
  ...MemberRemovalTarget.fields,
  ...invitationRoleLabelsField,
  memberName: Schema.String,
  memberEmail: Schema.String,
  memberRole: Schema.String
})
export type RemoveMemberDialogProps = typeof props.Type
export const MemberRemovalEvent = UiSchema.TaggedEnum({
  RemovedMember: { receipt: MemberRemovalReceipt },
  ObservedRemovalCapability: {
    ...MemberRemovalTarget.fields,
    canRemove: Schema.Boolean
  }
})

const Phase = UiSchema.TaggedEnum({
  Checking: {},
  Hidden: {},
  Ready: {},
  Opening: {},
  Confirming: {},
  Removing: {},
  Blocked: { message: Schema.String },
  Finished: {}
})
const Message = UiSchema.TaggedEnum({
  SettledRemovalCapability: { result: MemberRemovalRead },
  OpenedConfirmation: {},
  DismissedConfirmation: {},
  RestoredRemovalFocus: {},
  ConfirmedRemoval: {},
  SettledRemoval: { result: MemberRemovalResult }
})
const Def = Html.component({
  name: "RemoveMemberDialog",
  props,
  model: Phase,
  message: Message,
  events: MemberRemovalEvent,
  restore: false
})
const trigger = Html.ref("RemoveMemberTrigger", "button")
const unavailable = Html.ref("RemoveMemberUnavailable", "span")

const read = ({ organizationId, memberId }: typeof MemberRemovalTarget.Type) =>
  ReadMemberRemoval.make({ organizationId, memberId }).pipe(
    Command.map((result) => Message.SettledRemovalCapability({ result }))
  )

const trash = Def.fragment((h) =>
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
    .children(
      h.path.attr("d", "M10 11v6"),
      h.path.attr("d", "M14 11v6"),
      h.path.attr("d", "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"),
      h.path.attr("d", "M3 6h18"),
      h.path.attr("d", "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2")
    )
)

const identity = Def.fragment((h) => {
  const { memberName, memberEmail, memberRole, roles } = h.props
  const initial = (memberName || memberEmail).slice(0, 2).toUpperCase()
  const labels = Array.map(memberRole.split(","), (role) => {
    const key = role.trim()
    return (
      (roles && Object.hasOwn(roles, key) ? roles[key] : undefined) ??
      `${key.charAt(0).toUpperCase()}${key.slice(1)}`
    )
  })
  return h.div
    .class(
      "flex min-w-0 items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3"
    )
    .children(
      h.div
        .class("flex min-w-0 items-center gap-2")
        .children(
          h.span
            .attr("aria-hidden", "true")
            .class(
              "grid size-8 shrink-0 place-items-center rounded-full bg-muted font-medium"
            )
            .children(initial),
          h.div
            .class("grid min-w-0 gap-0.5 wrap-anywhere")
            .children(
              h.span.class("font-medium").children(memberName),
              h.span
                .class("text-xs text-muted-foreground")
                .children(memberEmail)
            )
        ),
      h.span
        .class(
          "inline-flex min-w-0 rounded-full border px-2 py-0.5 text-xs font-medium wrap-anywhere"
        )
        .children(labels.join(", "))
    )
})

export const RemoveMemberDialog = Def.make({
  init: ($) => $.set(Phase.Checking()).run(read($.props)),
  update: {
    SettledRemovalCapability: ($, { result }) => {
      const checking = Phase.is("Checking")($.model)
      if (!checking && !Phase.is("Opening")($.model)) return $
      const { organizationId, memberId } = $.props
      const canRemove =
        MemberRemovalRead.is("Loaded")(result) &&
        matchesMemberRemovalTarget($.props, result.capability) &&
        result.capability.canRemove
      const observed = MemberRemovalEvent.ObservedRemovalCapability({
        organizationId,
        memberId,
        canRemove
      })
      if (canRemove)
        return $.set(checking ? Phase.Ready() : Phase.Confirming()).emit(
          observed
        )
      if (checking) return $.set(Phase.Hidden()).emit(observed)
      const message = MemberRemovalRead.is("Unavailable")(result)
        ? "Could not verify removal permission."
        : memberRemovalCopy.denied
      return $.set(Phase.Blocked({ message })).emit(observed)
    },
    OpenedConfirmation: ($) =>
      Phase.is("Ready")($.model)
        ? $.set(Phase.Opening()).run(read($.props))
        : $,
    DismissedConfirmation: ($) => {
      if (Phase.is("Confirming")($.model)) {
        return $.set(Phase.Ready()).run(
          HtmlCommand.focus(trigger, () => Message.RestoredRemovalFocus())
        )
      }
      if (Phase.is("Blocked")($.model)) {
        return $.set(Phase.Hidden()).run(
          HtmlCommand.focus(unavailable, () => Message.RestoredRemovalFocus())
        )
      }
      return $
    },
    RestoredRemovalFocus: ($) => $,
    ConfirmedRemoval: ($) => {
      if (!Phase.is("Confirming")($.model)) return $
      const { organizationId, memberId } = $.props
      return $.set(Phase.Removing()).run(
        RemoveOrganizationMember.make({ organizationId, memberId }).pipe(
          Command.map((result) => Message.SettledRemoval({ result }))
        )
      )
    },
    SettledRemoval: ($, { result }) => {
      if (!Phase.is("Removing")($.model)) return $
      if (
        MemberRemovalResult.is("Confirmed")(result) &&
        matchesMemberRemovalTarget($.props, result.receipt)
      ) {
        return $.set(Phase.Finished()).emit(
          MemberRemovalEvent.RemovedMember({ receipt: result.receipt })
        )
      }
      const message = MemberRemovalResult.is("Denied")(result)
        ? memberRemovalCopy.denied
        : memberRemovalCopy.unconfirmed
      const { organizationId, memberId } = $.props
      return $.set(Phase.Blocked({ message })).emit(
        MemberRemovalEvent.ObservedRemovalCapability({
          organizationId,
          memberId,
          canRemove: false
        })
      )
    }
  },
  view: (h, phase) => {
    const opening = Phase.is("Opening")(phase)
    const confirming = Phase.is("Confirming")(phase)
    const pending = Phase.is("Removing")(phase)
    const blocked = Phase.is("Blocked")(phase)
    return h.div.class("flex shrink-0").children(
      (Phase.is("Ready")(phase) || opening) &&
        h.button
          .ref(trigger)
          .attrs({
            type: "button",
            "aria-label": memberRemovalCopy.action,
            "aria-haspopup": "dialog",
            "aria-busy": opening ? "true" : undefined,
            "aria-disabled": opening ? "true" : undefined
          })
          .class(
            buttonVariants({
              variant: "outline",
              size: "icon",
              class:
                "size-8 rounded-lg [&_svg]:size-4 border-border shadow-none dark:border-input dark:bg-input/30 dark:hover:bg-input/50 text-destructive hover:bg-muted hover:text-foreground"
            })
          )
          .on("click", Message.OpenedConfirmation())
          .children(trash(h)),
      Phase.is("Hidden")(phase) &&
        h.span
          .ref(unavailable)
          .attr("tabindex", "-1")
          .class("sr-only")
          .children("Member removal unavailable"),
      (confirming || pending || blocked) &&
        h.dialog
          .modal(true)
          .class(
            "fixed inset-0 m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-2rem)] max-w-xs overflow-y-auto rounded-xl bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/10 outline-none backdrop:bg-black/10 sm:max-w-sm"
          )
          .attrs({
            role: "alertdialog",
            "aria-labelledby": h.id("title"),
            "aria-describedby": h.id("description")
          })
          .on("cancel", Message.DismissedConfirmation(), {
            preventDefault: "always"
          })
          .children(
            h.div.class("grid gap-4").children(
              h.div
                .class(
                  "grid justify-items-center gap-1.5 text-center sm:grid-cols-[auto_1fr] sm:justify-items-start sm:gap-x-4 sm:text-start"
                )
                .children(
                  h.span
                    .class(
                      "mb-2 grid size-10 place-items-center rounded-md bg-destructive/10 text-destructive sm:row-span-2 [&_svg]:size-6"
                    )
                    .children(trash(h)),
                  h.h2
                    .id(h.id("title"))
                    .class("text-base font-medium sm:col-start-2")
                    .children(memberRemovalCopy.action),
                  h.p
                    .id(h.id("description"))
                    .class("text-muted-foreground sm:col-start-2")
                    .children(memberRemovalCopy.warning)
                ),
              identity(h),
              pending &&
                h.p
                  .attr("role", "status")
                  .class("sr-only")
                  .children("Removing member…"),
              blocked &&
                h.p
                  .attr("role", "alert")
                  .class("text-sm text-destructive")
                  .children(phase.message),
              h.div
                .class(
                  "-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end"
                )
                .children(
                  h.button
                    .attrs({ type: "button", autofocus: "" })
                    .class(buttonVariants({ variant: "outline", class: "h-8" }))
                    .disabled(pending)
                    .on("click", Message.DismissedConfirmation())
                    .children("Cancel"),
                  h.button
                    .attrs({
                      type: "button",
                      "aria-disabled": confirming ? undefined : "true",
                      "data-loading": pending ? "" : undefined
                    })
                    .class(
                      buttonVariants({
                        variant: "destructive",
                        class: "h-8 aria-disabled:opacity-50"
                      })
                    )
                    .on("click", Message.ConfirmedRemoval())
                    .children(memberRemovalCopy.action)
                )
            )
          )
    )
  }
})
