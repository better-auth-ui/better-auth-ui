import {
  agentAuthPlugin as coreAgentAuthPlugin,
  type AgentAuthPluginOptions
} from "@better-auth-ui/core/plugins/agent-auth"
import { makeAgentApproval } from "./agent-auth/agent-approval"
import { makeAgentAuthorizations } from "./agent-auth/agent-authorizations"

export function agentAuthPlugin(options: AgentAuthPluginOptions) {
  const core = coreAgentAuthPlugin(options)
  return {
    ...core,
    views: { auth: { agentApproval: makeAgentApproval(core) } },
    securityCards: core.grants ? [makeAgentAuthorizations(core)] : []
  }
}
