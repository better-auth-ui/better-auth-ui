import { Option, Schema, Array } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import type { AgentAuthorization } from "@better-auth-ui/core/plugins/agent-auth"

const Grant = Schema.Struct({
  capability: Schema.String,
  maybeDescription: Schema.Option(Schema.String),
  status: Schema.Literals(["active", "pending", "denied", "revoked"])
})

export const Agent = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  host: Schema.String,
  mode: Schema.Literals(["delegated", "autonomous"]),
  grants: Schema.Array(Grant)
})

export function grantRow(agent: AgentAuthorization): typeof Agent.Type {
  return {
    id: agent.id,
    name: agent.name,
    mode: agent.mode,
    host: agent.hostName ?? agent.hostId,
    grants: Array.map(agent.grants, (grant) => ({
      capability: grant.capability,
      status: grant.status,
      maybeDescription: Option.fromNullishOr(grant.description)
    }))
  }
}

export const cancelRef = Html.ref("grants-cancel", "button")
export const confirmRef = Html.ref("grants-confirm", "button")

const target = { agentId: Schema.String, capability: Schema.String }

export const Phase = UiSchema.TaggedEnum({
  Loading: {},
  ListFailed: {},
  Ready: {},
  Confirming: { ...target, failed: Schema.Boolean },
  Revoking: target
})

export const Message = UiSchema.TaggedEnum({
  LoadedAgents: { agents: Schema.Array(Agent) },
  FailedList: {},
  SelectedGrant: target,
  WrappedDialogTab: { reverse: Schema.Boolean },
  FocusedDialogButton: {},
  CancelledRevoke: {},
  ConfirmedRevoke: {},
  RevokedGrant: {},
  FailedRevoke: {}
})

export const grantsProps = Schema.Struct({
  className: Schema.optionalKey(Schema.String),
  userId: Schema.optionalKey(Schema.NullOr(Schema.String))
})

export const Def = Html.component({
  name: "SessionAgentGrants",
  props: grantsProps,
  model: Schema.Struct({ phase: Phase, agents: Schema.Array(Agent) }),
  message: Message,
  restore: false
})
