import { Layer, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"

const target = { organizationId: Schema.String }

export const LifecycleCapability = Schema.Struct({
  ...target,
  canDelete: Schema.Boolean
})

export const LifecycleReceipt = Schema.Struct({
  ...target,
  action: Schema.Literals(["leave", "delete"])
})
export type OrganizationLifecycleAction = typeof LifecycleReceipt.Type.action

export const LifecycleCapabilityResult = UiSchema.TaggedEnum({
  Loaded: { capability: LifecycleCapability },
  Unavailable: {}
})

export const LifecycleActionResult = UiSchema.TaggedEnum({
  Confirmed: { receipt: LifecycleReceipt },
  Unavailable: {}
})

export const OrganizationLifecycleEvent = UiSchema.TaggedEnum({
  Completed: LifecycleReceipt.fields
})

export class ReadOrganizationLifecycle extends Command.Service<ReadOrganizationLifecycle>()(
  "organization/ReadLifecycle",
  { args: target, success: LifecycleCapabilityResult }
) {}

export class RunOrganizationLifecycleAction extends Command.Service<RunOrganizationLifecycleAction>()(
  "organization/RunLifecycleAction",
  { args: LifecycleReceipt.fields, success: LifecycleActionResult }
) {}

export type OrganizationLifecycleCommands = {
  readonly read: typeof ReadOrganizationLifecycle.Service
  readonly runAction: typeof RunOrganizationLifecycleAction.Service
}

export const organizationLifecycleCommandsLayer = ({
  read,
  runAction
}: OrganizationLifecycleCommands) =>
  Layer.mergeAll(
    ReadOrganizationLifecycle.toLayer(read),
    RunOrganizationLifecycleAction.toLayer(runAction)
  )
