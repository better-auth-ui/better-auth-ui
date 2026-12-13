import { Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import {
  DeleteDynamicRole,
  DynamicRoleDeleteResult,
  DynamicRoleDeleteScope,
  matchesDeleteReceipt
} from "./dynamic-role-delete-commands"

const Name = Schema.Redacted(Schema.String)
const Feedback = Schema.Literals([
  "inUse",
  "denied",
  "unavailable",
  "unconfirmed"
])
const Phase = UiSchema.TaggedEnum({
  Confirming: { name: Name },
  Pending: { name: Name },
  Blocked: { reason: Feedback }
})
const Message = UiSchema.TaggedEnum({
  Dismissed: {},
  Submitted: {},
  Settled: { result: DynamicRoleDeleteResult }
})
const Event = UiSchema.TaggedEnum({ Closed: {}, Deleted: {}, Reconcile: {} })
const Dialog = Html.component({
  name: "DynamicRoleDeleteDialog",
  props: Schema.Struct({
    ...DynamicRoleDeleteScope.fields,
    roleName: Schema.NullOr(Name),
    allowed: Schema.Boolean
  }),
  model: Phase,
  message: Message,
  events: Event,
  restore: false
})
const copy = {
  inUse: "This role is in use and cannot be deleted.",
  denied: "You no longer have access to delete this role.",
  unavailable: "Could not delete this role.",
  unconfirmed:
    "Could not confirm deletion. Check the refreshed role list before trying again."
}

export const DynamicRoleDeleteDialog = Dialog.make({
  init: ($) =>
    $.props.roleName
      ? Phase.Confirming({ name: $.props.roleName })
      : Phase.Blocked({ reason: "denied" }),
  update: {
    Dismissed: ($) =>
      Phase.is("Pending")($.model) ? $ : $.emit(Event.Closed()),
    Submitted: ($) => {
      if (!Phase.is("Confirming")($.model) || !$.props.allowed) return $
      const { organizationId, roleId } = $.props
      return $.set(Phase.Pending({ name: $.model.name })).run(
        DeleteDynamicRole.make({ organizationId, roleId }).pipe(
          Command.map((result) => Message.Settled({ result }))
        )
      )
    },
    Settled: ($, { result }) => {
      if (!Phase.is("Pending")($.model)) return $
      const reconcile = (reason: typeof Feedback.Type) =>
        $.set(Phase.Blocked({ reason })).emit(Event.Reconcile())
      return DynamicRoleDeleteResult.match(result, {
        Deleted: ({ receipt }) =>
          matchesDeleteReceipt(receipt, $.props)
            ? $.emit(Event.Deleted())
            : reconcile("unconfirmed"),
        InUse: () => reconcile("inUse"),
        Denied: () => reconcile("denied"),
        Unavailable: () => $.set(Phase.Blocked({ reason: "unavailable" })),
        Unconfirmed: () => reconcile("unconfirmed")
      })
    }
  },
  view: (h, phase) => {
    const pending = Phase.is("Pending")(phase)
    const description = h.id("description")
    return h.dialog
      .modal(true)
      .attrs({
        role: "alertdialog",
        "aria-labelledby": h.id("title"),
        "aria-describedby": description
      })
      .class(
        "fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-xl bg-popover p-4 text-popover-foreground ring-1 ring-foreground/10 outline-none backdrop:bg-black/10 backdrop:backdrop-blur-xs"
      )
      .on("cancel", Message.Dismissed(), { preventDefault: "always" })
      .children(
        h.form
          .class("grid min-w-0 gap-4")
          .attrs({
            "aria-labelledby": h.id("title"),
            "aria-busy": pending ? "true" : undefined
          })
          .on("submit", Message.Submitted(), { preventDefault: "always" })
          .children(
            h.h2.id(h.id("title")).class("font-medium").children("Delete role"),
            Phase.is("Blocked")(phase)
              ? h.p
                  .id(description)
                  .attr("role", "alert")
                  .class("text-sm text-destructive")
                  .children(copy[phase.reason])
              : h.p
                  .id(description)
                  .class("text-sm text-muted-foreground wrap-anywhere")
                  .children(
                    "Delete ",
                    h.strong
                      .class("text-foreground")
                      .children(Redacted.value(phase.name)),
                    " from this organization? This cannot be undone."
                  ),
            pending &&
              h.p
                .attr("role", "status")
                .class("sr-only")
                .children("Deleting role…"),
            h.div.class("flex flex-wrap justify-end gap-2").children(
              h.button
                .attrs({ type: "button", autofocus: "" })
                .class(buttonVariants({ variant: "outline" }))
                .disabled(pending)
                .on("click", Message.Dismissed())
                .children("Cancel"),
              h.button
                .attr("type", "submit")
                .class(buttonVariants({ variant: "destructive" }))
                .disabled(!Phase.is("Confirming")(phase) || !h.props.allowed)
                .children("Delete role")
            )
          )
      )
  }
})
