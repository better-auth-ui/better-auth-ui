import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { separator } from "#ui/separator"
import { card, cardContent } from "../../ui/card"
import { DeleteOrganizationDialog } from "./delete-organization-dialog"
import { LeaveOrganizationDialog } from "./leave-organization-dialog"
import {
  LifecycleActionResult,
  LifecycleCapabilityResult,
  LifecycleReceipt,
  OrganizationLifecycleEvent,
  ReadOrganizationLifecycle,
  RunOrganizationLifecycleAction,
  type OrganizationLifecycleAction
} from "./lifecycle-commands"
import { lifecycleCopy, lifecycleIdentityFields } from "./lifecycle-dialog"

export { OrganizationLifecycleEvent } from "./lifecycle-commands"

const targetProps = {
  organizationId: Schema.String,
  ...lifecycleIdentityFields
}
const props = Schema.Struct({
  ...targetProps,
  className: Schema.optionalKey(Schema.String)
})
export type OrganizationDangerZoneProps = typeof props.Type

const capabilities = { canDelete: Schema.Boolean }
const confirmation = { ...capabilities, action: LifecycleReceipt.fields.action }
const Phase = UiSchema.TaggedEnum({
  Loading: {},
  ReadFailed: {},
  Ready: capabilities,
  Confirming: { ...confirmation, failed: Schema.Boolean },
  Pending: confirmation,
  Completed: { action: LifecycleReceipt.fields.action }
})
const Message = UiSchema.TaggedEnum({
  RetriedRead: {},
  SettledRead: { result: LifecycleCapabilityResult },
  OpenedDialog: { action: LifecycleReceipt.fields.action },
  DismissedDialog: { action: LifecycleReceipt.fields.action },
  RestoredTriggerFocus: {},
  ConfirmedDialog: { action: LifecycleReceipt.fields.action },
  SettledAction: { result: LifecycleActionResult }
})

const Def = Html.component({
  name: "OrganizationLifecycleActions",
  props: Schema.Struct(targetProps),
  model: Phase,
  message: Message,
  events: OrganizationLifecycleEvent,
  restore: false
})

const read = (organizationId: string) =>
  ReadOrganizationLifecycle.make({ organizationId }).pipe(
    Command.map((result) => Message.SettledRead({ result }))
  )

const triggers = {
  leave: Html.ref("LeaveOrganizationTrigger", "button"),
  delete: Html.ref("DeleteOrganizationTrigger", "button")
}

const update = Def.update({
  RetriedRead: ($) =>
    Phase.is("ReadFailed")($.model)
      ? $.set(Phase.Loading()).run(read($.props.organizationId))
      : $,

  SettledRead: ($, { result }) => {
    if (!Phase.is("Loading")($.model)) return $
    if (
      !LifecycleCapabilityResult.is("Loaded")(result) ||
      result.capability.organizationId !== $.props.organizationId
    )
      return $.set(Phase.ReadFailed())
    return $.set(Phase.Ready({ canDelete: result.capability.canDelete }))
  },

  OpenedDialog: ($, { action }) => {
    if (
      !Phase.is("Ready")($.model) ||
      (action === "delete" && !$.model.canDelete)
    )
      return $
    return $.set(
      Phase.Confirming({ action, canDelete: $.model.canDelete, failed: false })
    )
  },

  DismissedDialog: ($, { action }) =>
    Phase.is("Confirming")($.model) && action === $.model.action
      ? $.set(Phase.Ready({ canDelete: $.model.canDelete })).run(
          HtmlCommand.focus(triggers[action], () =>
            Message.RestoredTriggerFocus()
          )
        )
      : $,

  RestoredTriggerFocus: ($) => $,

  ConfirmedDialog: ($, { action }) => {
    if (!Phase.is("Confirming")($.model) || action !== $.model.action) return $
    return $.set(Phase.Pending({ canDelete: $.model.canDelete, action })).run(
      RunOrganizationLifecycleAction.make({
        organizationId: $.props.organizationId,
        action
      }).pipe(Command.map((result) => Message.SettledAction({ result })))
    )
  },

  SettledAction: ($, { result }) => {
    if (!Phase.is("Pending")($.model)) return $
    const { action, canDelete } = $.model
    const { organizationId } = $.props
    if (
      !LifecycleActionResult.is("Confirmed")(result) ||
      result.receipt.organizationId !== organizationId ||
      result.receipt.action !== action
    )
      return $.set(Phase.Confirming({ action, canDelete, failed: true }))
    return $.set(Phase.Completed({ action })).emit(
      OrganizationLifecycleEvent.Completed({ action, organizationId })
    )
  }
})

const rowStyle =
  "flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
const skeletonRow = Def.fragment((h) =>
  h.div
    .attr("aria-hidden", "true")
    .class(rowStyle, "motion-safe:animate-pulse")
    .children(
      h.div
        .class("flex min-w-0 flex-col gap-1")
        .children(
          h.span
            .attr("data-slot", "skeleton")
            .class("h-3.5 w-40 max-w-full rounded-md bg-muted"),
          h.span
            .attr("data-slot", "skeleton")
            .class("h-3 w-64 max-w-full rounded-md bg-muted")
        ),
      h.span
        .attr("data-slot", "skeleton")
        .class("h-8 w-36 shrink-0 rounded-md bg-muted")
    )
)

const actionSeparator = Def.fragment((h) => separator(h, { class: "my-4" }))

const actionRow = Def.fragment(
  (h, action: OrganizationLifecycleAction, pending: boolean) => {
    const { title, description } = lifecycleCopy[action]
    return h.div.class(rowStyle).children(
      h.div.children(
        h.p.class("text-sm/tight font-medium").children(title),
        h.p.class("mt-0.5 text-xs text-muted-foreground").children(description)
      ),
      h.button
        .ref(triggers[action])
        .attrs({ type: "button", "aria-haspopup": "dialog" })
        .class(
          buttonVariants({
            size: "sm",
            variant: "outline",
            class:
              "h-auto min-h-7 gap-1 rounded-[min(var(--radius-md),12px)] border-border bg-clip-padding text-[0.8rem] leading-(--text-sm--line-height) whitespace-normal text-destructive shadow-none outline-none hover:bg-muted hover:text-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 dark:border-input dark:bg-input/30 dark:hover:bg-input/50"
          })
        )
        .disabled(pending)
        .on("click", Message.OpenedDialog({ action }))
        .children(title)
    )
  }
)

const actions = Def.fragment((h, phase: typeof Phase.Type) => {
  if (Phase.is("Loading")(phase)) return skeletonRow(h)
  if (Phase.is("ReadFailed")(phase))
    return h.div.class("grid justify-items-start gap-2").children(
      h.p
        .attr("role", "alert")
        .class("text-sm text-destructive")
        .children("Could not load organization actions."),
      h.button
        .attr("type", "button")
        .class(buttonVariants({ size: "sm", variant: "outline" }))
        .on("click", Message.RetriedRead())
        .children("Try again")
    )
  if (Phase.is("Completed")(phase))
    return h.p
      .attr("role", "status")
      .class("text-sm text-muted-foreground")
      .children(lifecycleCopy[phase.action].success)

  const pending = Phase.is("Pending")(phase)
  const confirming = Phase.is("Confirming")(phase)
  const dialog = () => {
    if (!pending && !confirming) return false as const
    const { action } = phase
    const Dialog =
      action === "leave" ? LeaveOrganizationDialog : DeleteOrganizationDialog
    return Dialog(h, {
      key: action,
      props: {
        name: h.props.name,
        ...(h.props.slug !== undefined && { slug: h.props.slug }),
        ...(h.props.logo !== undefined && { logo: h.props.logo }),
        pending,
        failed: confirming && phase.failed
      },
      onEmit: {
        Dismissed: () => Message.DismissedDialog({ action }),
        Confirmed: () => Message.ConfirmedDialog({ action })
      }
    })
  }

  return [
    actionRow(h, "leave", pending),
    phase.canDelete && actionSeparator(h),
    phase.canDelete && actionRow(h, "delete", pending),
    dialog()
  ]
})

const OrganizationLifecycleActions = Def.make({
  init: ($) => $.set(Phase.Loading()).run(read($.props.organizationId)),
  update,
  view: (h, phase) =>
    card(h)
      .attrs({
        "aria-label": "Organization lifecycle",
        "aria-busy": Phase.is("Loading")(phase) ? "true" : undefined
      })
      .children(cardContent(h).children(actions(h, phase)))
})

export const OrganizationDangerZone = Html.component({
  name: "OrganizationDangerZone",
  props,
  model: Schema.Null,
  message: OrganizationLifecycleEvent,
  events: OrganizationLifecycleEvent,
  restore: false
}).make({
  init: () => null,
  update: {
    Completed: ($, event) =>
      event.organizationId === $.props.organizationId ? $.emit(event) : $
  },
  view: (h) => {
    const { className, ...target } = h.props
    return h.div.class("flex w-full flex-col gap-3", className).children(
      h.h2
        .class("text-sm font-semibold text-destructive")
        .children("Danger zone"),
      // A different opened organization starts a fresh scope; the active session organization is irrelevant.
      OrganizationLifecycleActions(h, {
        key: target.organizationId,
        props: target,
        onEmit: {
          Completed: ({ action, organizationId }) =>
            OrganizationLifecycleEvent.Completed({ action, organizationId })
        }
      })
    )
  }
})
