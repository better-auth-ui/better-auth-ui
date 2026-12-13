import type { AgentAuthAdapter } from "@better-auth-ui/core/plugins/agent-auth"

// The Integrations story shows grants, not a pending approval request.
export const agentAuthorizationsAdapter: AgentAuthAdapter = {
  getApproval: () =>
    Promise.reject(new Error("No approval is pending in this story.")),
  approve: () =>
    Promise.reject(new Error("No approval is pending in this story.")),
  deny: () =>
    Promise.reject(new Error("No approval is pending in this story.")),
  listAgents: () =>
    Promise.resolve([
      {
        createdAt: new Date("2026-07-11T09:00:00Z"),
        grants: [
          {
            approvalStrength: "session",
            capability: "calendar.read",
            description: "Read upcoming calendar events",
            status: "active"
          },
          {
            approvalStrength: "webauthn",
            capability: "email.send",
            description: "Draft and send email messages",
            status: "pending"
          }
        ],
        hostId: "codex-desktop",
        hostName: "Codex Desktop",
        id: "agent_storybook",
        lastUsedAt: new Date("2026-08-23T08:15:00Z"),
        mode: "delegated",
        name: "Workspace assistant",
        status: "active"
      }
    ]),
  revoke: () => Promise.resolve()
}
