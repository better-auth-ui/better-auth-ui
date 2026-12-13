import { expect, it, vi } from "vitest"
import type { AgentAuthAdapter } from "@better-auth-ui/core/plugins/agent-auth"
import { agentAuthPlugin } from "./components/auth/agent-auth-plugin"

it("registers the approval independently of the security card without contacting the adapter", () => {
  const adapter = {
    getApproval: vi.fn<AgentAuthAdapter["getApproval"]>(),
    listAgents: vi.fn<AgentAuthAdapter["listAgents"]>(),
    approve: vi.fn<AgentAuthAdapter["approve"]>(),
    deny: vi.fn<AgentAuthAdapter["deny"]>(),
    revoke: vi.fn<AgentAuthAdapter["revoke"]>()
  } satisfies AgentAuthAdapter
  const registered = agentAuthPlugin({ adapter })
  expect(registered.viewPaths.auth.agentApproval).toBe("agent-approval")
  expect(registered.views.auth.agentApproval).toBeDefined()
  expect(registered.securityCards).toHaveLength(1)
  const noCard = agentAuthPlugin({
    adapter,
    grants: false,
    path: "review-agent"
  })
  expect(noCard.viewPaths.auth.agentApproval).toBe("review-agent")
  expect(noCard.views.auth.agentApproval).toBeDefined()
  expect(noCard.securityCards).toStrictEqual([])
  for (const operation of Object.values(adapter))
    expect(operation).not.toHaveBeenCalled()
})
