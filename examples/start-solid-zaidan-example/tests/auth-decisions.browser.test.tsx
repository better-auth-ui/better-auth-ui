import { AuthProvider } from "@/components/auth/auth-provider"
import { AgentApproval } from "@/components/auth/agent-auth/agent-approval"
import { AuthorizedApplication } from "@/components/auth/oauth-provider/authorized-application"
import { agentAuthPlugin } from "@/lib/auth/agent-auth-plugin"
import { oauthProviderPlugin } from "@/lib/auth/oauth-provider-plugin"
import { agentAuthLocalization } from "@better-auth-ui/core/plugins/agent-auth"
import { oauthProviderLocalization } from "@better-auth-ui/core/plugins/oauth-provider"
import { QueryClient } from "@tanstack/solid-query"
import { cleanup, render, screen, waitFor } from "@solidjs/testing-library"
import { afterEach, assert, expect, it, vi } from "vitest"
import { userEvent } from "vitest/browser"
import "@/styles/globals.css"

const now = new Date()
const session = {
  session: {
    id: "session",
    token: "token",
    userId: "user",
    createdAt: now,
    updatedAt: now,
    expiresAt: new Date(Date.now() + 60_000)
  },
  user: {
    id: "user",
    name: "Ada",
    email: "ada@example.com",
    emailVerified: true,
    createdAt: now,
    updatedAt: now
  }
}

afterEach(() => {
  cleanup()
  window.history.replaceState({}, "", "/")
})
it("keeps decisions visible and preserves capability selection when limits are opened", async () => {
  window.history.replaceState({}, "", "/auth/agent?agent_id=agent")
  const capabilities = Array.from({ length: 24 }, (_, number) => ({
    capability: `capability_${number + 1}`,
    status: "pending",
    approvalStrength: "session",
    constraints: { maxItems: number + 1 }
  }))
  const [firstGrant] = capabilities
  assert.exists(firstGrant)
  const approve = vi.fn<() => Promise<void>>(async () => {})
  const adapter = {
    getApproval: () =>
      Promise.resolve({
        id: "agent",
        name: "Agent",
        hostId: "host",
        mode: "delegated",
        status: "pending",
        createdAt: now,
        grants: capabilities,
        requestedCapabilities: capabilities
      }),
    approve,
    deny: vi.fn<() => Promise<void>>(async () => {}),
    listAgents: () => Promise.resolve([]),
    revoke: async () => {}
  } as never
  const authClient = { getSession: () => Promise.resolve(session) } as never
  render(() => (
    <AuthProvider
      authClient={authClient}
      navigate={vi.fn<(...args: unknown[]) => void>()}
      plugins={[agentAuthPlugin({ adapter })]}
      queryClient={new QueryClient()}
    >
      {() => <AgentApproval />}
    </AuthProvider>
  ))
  const checkbox = await screen.findByRole("checkbox", {
    name: firstGrant.capability
  })
  const region = screen.getByRole("region", {
    name: agentAuthLocalization.approvalTitle
  })
  const allow = screen.getByRole("button", {
    name: agentAuthLocalization.allow
  })
  const deny = screen.getByRole("button", { name: agentAuthLocalization.deny })
  const identity = region.querySelector(
    '[data-slot="card-header"]'
  )?.firstElementChild
  assert.exists(identity)
  const firstAvatar = identity.firstElementChild?.getBoundingClientRect()
  const lastAvatar = identity.lastElementChild?.getBoundingClientRect()
  assert.exists(firstAvatar)
  assert.exists(lastAvatar)
  const regionBounds = region.getBoundingClientRect()
  expect(
    Math.abs(
      (firstAvatar.left + lastAvatar.right) / 2 -
        (regionBounds.left + regionBounds.right) / 2
    )
  ).toBeLessThanOrEqual(1)
  expect(region.scrollHeight).toBeGreaterThan(region.clientHeight)
  const summary = screen.getAllByText(agentAuthLocalization.constraints, {
    selector: "summary"
  })[0]
  assert.exists(summary)
  summary.focus()
  await userEvent.keyboard("{Enter}")
  expect(summary.closest("details")).toHaveProperty("open", true)
  expect(approve).not.toHaveBeenCalled()
  expect(checkbox).toBeChecked()
  await userEvent.click(
    screen.getByText(firstGrant.capability, { selector: "label" })
  )
  expect(checkbox).not.toBeChecked()
  for (const button of [allow, deny]) {
    const bounds = button.getBoundingClientRect()
    expect(bounds.top).toBeGreaterThanOrEqual(
      region.getBoundingClientRect().bottom
    )
    expect(bounds.bottom).toBeLessThanOrEqual(window.innerHeight)
  }
  await userEvent.click(allow)
  await waitFor(() => {
    expect(approve).toHaveBeenCalledWith({
      agentId: "agent",
      approvalId: undefined,
      userCode: undefined,
      capabilities: capabilities.slice(1).map((grant) => grant.capability)
    })
  })
})
it("expands granted permissions without moving or invoking the revoke action", async () => {
  const remove = vi.fn<() => Promise<Record<string, never>>>(() =>
    Promise.resolve({})
  )
  const authClient = {
    getSession: () => Promise.resolve(session),
    oauth2: {
      publicClient: () =>
        Promise.resolve({ client_id: "app", client_name: "App" }),
      deleteConsent: remove
    }
  } as never
  render(() => (
    <AuthProvider
      authClient={authClient}
      navigate={vi.fn<(...args: unknown[]) => void>()}
      plugins={[oauthProviderPlugin()]}
      queryClient={new QueryClient()}
    >
      {() => (
        <AuthorizedApplication
          application={{
            clientId: "app",
            consentIds: ["consent"],
            scopes: ["profile", "email"]
          }}
        />
      )}
    </AuthProvider>
  ))
  await screen.findByText("App", { exact: true })
  const summary = screen.getByText(oauthProviderLocalization.permissions)
  const revoke = screen.getByRole("button", {
    name: oauthProviderLocalization.removeAuthorization
  })
  const before = revoke.getBoundingClientRect().top
  await userEvent.click(summary)
  const details = summary.closest("details")
  assert.exists(details)
  expect(details.open).toBe(true)
  expect(details.querySelectorAll("li")).toHaveLength(2)
  expect(revoke.getBoundingClientRect().top).toBe(before)
  expect(remove).not.toHaveBeenCalled()
  await userEvent.click(summary)
  expect(details.open).toBe(false)
})
