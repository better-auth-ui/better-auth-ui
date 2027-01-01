import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { BrowserHost, Html, HtmlCommand } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { DeleteOrganizationDialog } from "../../components/auth/organization/delete-organization-dialog"
import { LeaveOrganizationDialog } from "../../components/auth/organization/leave-organization-dialog"
import {
  LifecycleActionResult,
  LifecycleCapabilityResult,
  LifecycleReceipt,
  organizationLifecycleCommandsLayer
} from "../../components/auth/organization/lifecycle-commands"
import { lifecycleCopy } from "../../components/auth/organization/lifecycle-dialog"
import { OrganizationDangerZone } from "../../components/auth/organization/organization-danger-zone"
import { renderPreviewCanvas } from "./preview-canvas"

const identity = { name: "Design Studio", slug: "design-studio" }
const openedId = "preview-design-studio"

export const renderOrganizationDangerZonePreview = () =>
  renderPreviewCanvas(false, (root) =>
    BrowserHost.mountEffect(
      OrganizationDangerZone,
      { organizationId: openedId, ...identity },
      root
    ).pipe(
      Effect.provide(
        organizationLifecycleCommandsLayer({
          read: ({ organizationId }) =>
            Effect.succeed(
              LifecycleCapabilityResult.Loaded({
                capability: { organizationId, canDelete: true }
              })
            ),
          runAction: (receipt) =>
            Effect.succeed(LifecycleActionResult.Confirmed({ receipt }))
        })
      )
    )
  )

const Phase = UiSchema.TaggedEnum({
  Ready: {},
  Confirming: {},
  Pending: {},
  Completed: {}
})

const Message = UiSchema.TaggedEnum({
  OpenedDialog: {},
  DismissedDialog: {},
  ConfirmedDialog: {},
  CompletedSimulation: {},
  RestoredTriggerFocus: {}
})

const trigger = Html.ref("LifecyclePreviewTrigger", "button")
const restoreFocus = HtmlCommand.focus(trigger, () =>
  Message.RestoredTriggerFocus()
)
const SimulateCompletion = Command.make("SimulateLifecycleCompletion", {}, () =>
  Effect.sleep("750 millis")
)

const DialogPreview = Html.component({
  name: "LifecycleDialogPreview",
  props: Schema.Struct({ action: LifecycleReceipt.fields.action }),
  model: Phase,
  message: Message,
  restore: false
}).make({
  // The canvas mounts off-document; open the native modal only from the attached trigger.
  init: () => Phase.Ready(),
  update: {
    OpenedDialog: ($) =>
      Phase.is("Ready")($.model) || Phase.is("Completed")($.model)
        ? $.set(Phase.Confirming())
        : $,

    DismissedDialog: ($) =>
      Phase.is("Confirming")($.model)
        ? $.set(Phase.Ready()).run(restoreFocus)
        : $,

    ConfirmedDialog: ($) =>
      Phase.is("Confirming")($.model)
        ? $.set(Phase.Pending()).run(
            SimulateCompletion.make().pipe(
              Command.map(() => Message.CompletedSimulation())
            )
          )
        : $,

    CompletedSimulation: ($) =>
      Phase.is("Pending")($.model)
        ? $.set(Phase.Completed()).run(restoreFocus)
        : $,

    RestoredTriggerFocus: ($) => $
  },
  view: (h, phase) => {
    const { action } = h.props
    const { title, success } = lifecycleCopy[action]
    const Dialog =
      action === "leave" ? LeaveOrganizationDialog : DeleteOrganizationDialog
    const pending = Phase.is("Pending")(phase)
    return h.div.class("grid justify-items-center gap-3").children(
      h.button
        .ref(trigger)
        .attrs({ type: "button", "aria-haspopup": "dialog" })
        .class(buttonVariants({ variant: "outline" }))
        .disabled(pending)
        .on("click", Message.OpenedDialog())
        .children(title),
      (Phase.is("Confirming")(phase) || pending) &&
        Dialog(h, {
          props: { ...identity, pending },
          onEmit: {
            Dismissed: () => Message.DismissedDialog(),
            Confirmed: () => Message.ConfirmedDialog()
          }
        }),
      Phase.is("Completed")(phase) &&
        h.p
          .attr("role", "status")
          .class("text-sm text-muted-foreground")
          .children(success)
    )
  }
})

export const renderLeaveOrganizationDialogPreview = () =>
  renderPreviewCanvas(false, (root) =>
    BrowserHost.mountEffect(DialogPreview, { action: "leave" }, root)
  )

export const renderDeleteOrganizationDialogPreview = () =>
  renderPreviewCanvas(false, (root) =>
    BrowserHost.mountEffect(DialogPreview, { action: "delete" }, root)
  )
