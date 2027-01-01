import { type AuthClient, resolveAuthConfig } from "@better-auth-ui/core"
import { organizationPlugin } from "@better-auth-ui/core/plugins/organization"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { OrganizationInvitations } from "../src/components/auth/organization/organization-invitations"
import { OrganizationMembers } from "../src/components/auth/organization/organization-members"
import type * as BetterAuthUiReactModule from "@better-auth-ui/react"

const plugin = organizationPlugin({ teams: true })
const config = resolveAuthConfig({ authClient: {} as AuthClient })
const organization = { id: "org", name: "Acme", slug: "acme" }
const member = {
  id: "member",
  organizationId: organization.id,
  role: "member",
  userId: "ada",
  user: { id: "ada", name: "Ada", email: "ada@example.com" }
}
const invitation = {
  id: "invitation",
  organizationId: organization.id,
  email: "invitee@example.com",
  role: "member",
  status: "pending",
  createdAt: new Date("2026-01-01T00:00:00Z")
}
let membersPending = true
let activeOrganization = organization
let members = [member]
let invitations: (typeof invitation)[] | undefined
let createPermissionPending = false
let canSelect = true
const mutation = {
  mutate: vi.fn<(...args: unknown[]) => unknown>(),
  mutateAsync: vi.fn<(...args: unknown[]) => unknown>(),
  isPending: false
}

vi.mock("../src/lib/auth/organization-plugin", () => ({
  organizationPlugin: Object.assign(() => plugin, { id: "organization" })
}))

vi.mock("@better-auth-ui/react", async (importOriginal) => ({
  ...(await importOriginal<typeof BetterAuthUiReactModule>()),
  useAuth: () => config,
  useAuthPlugin: () => plugin,
  useSession: () => ({ data: { user: { id: "viewer" } } })
}))
vi.mock("@better-auth-ui/react/plugins/organization", () => ({
  useActiveOrganization: () => ({
    data: activeOrganization,
    isPending: false
  }),
  useActiveMemberRole: () => ({ data: { role: "owner" } }),
  useHasPermission: (
    _client: unknown,
    options: { permissions: { invitation?: string[]; member?: string[] } }
  ) => {
    const create = options.permissions.invitation?.includes("create")
    return {
      data: { success: create ? false : canSelect },
      isPending: create ? createPermissionPending : false
    }
  },
  useListOrganizationMembers: (
    _client: unknown,
    options?: { query?: { filterField?: string } }
  ) => ({
    data: { members, total: 2 },
    isPending: options?.query?.filterField ? false : membersPending
  }),
  useListOrganizationInvitations: () => ({
    data: invitations,
    isPending: invitations === undefined
  }),
  useListUserTeams: () => ({ data: [], isPending: false }),
  useListRoles: () => ({ data: undefined }),
  useListTeams: () => ({ data: [] }),
  useCancelInvitation: () => mutation,
  useInviteMember: () => mutation,
  useRemoveMember: () => mutation,
  useUpdateMemberRole: () => mutation,
  useLeaveOrganization: () => mutation
}))

beforeEach(() => {
  membersPending = true
  activeOrganization = organization
  members = [member]
  invitations = [invitation]
  createPermissionPending = false
  canSelect = true
})
afterEach(() => {
  cleanup()
  window.localStorage.clear()
  window.history.replaceState({}, "", "/")
})

function expectAligned(table: Element, count: number) {
  expect(table.querySelectorAll("thead th")).toHaveLength(count)
  const rows = table.querySelectorAll("tbody tr")
  expect(rows.length).toBeGreaterThan(0)
  for (const row of rows) expect(row.children).toHaveLength(count)
}

describe("Radix organization people columns", () => {
  it.each([false, true])(
    "keeps member columns aligned while loading and changing permissions, hidden: %s",
    async (hidden) => {
      if (hidden) {
        window.localStorage.setItem(
          "better-auth-ui:organization-table:organizationMembers:columns",
          JSON.stringify({ role: false, teams: false })
        )
      }
      const view = render(<OrganizationMembers />)
      const table = await screen.findByRole("table", {
        name: plugin.localization.members
      })
      const count = hidden ? 3 : 5
      await waitFor(() => {
        expectAligned(table, count)
      })
      const headerText = table.querySelector("thead")?.textContent ?? ""
      expect(headerText.includes(plugin.localization.role)).toBe(!hidden)

      membersPending = false
      view.rerender(<OrganizationMembers />)
      await screen.findByText("ada@example.com")
      expectAligned(table, count)

      canSelect = false
      view.rerender(<OrganizationMembers />)
      await waitFor(() => {
        expectAligned(table, hidden ? 2 : 3)
      })
    }
  )

  it.each([false, true])(
    "keeps invitation permissions and loading cells aligned with hidden columns: %s",
    async (hidden) => {
      if (hidden) {
        window.localStorage.setItem(
          "better-auth-ui:organization-table:organizationInvitations:columns",
          JSON.stringify({ createdAt: false, role: false, status: false })
        )
      }
      createPermissionPending = true
      const view = render(<OrganizationInvitations />)
      const table = await screen.findByRole("table", {
        name: plugin.localization.invitations
      })
      const count = hidden ? 3 : 6
      await waitFor(() => {
        expectAligned(table, count)
      })

      createPermissionPending = false
      view.rerender(<OrganizationInvitations />)
      await screen.findByText(invitation.email)
      expectAligned(table, count)

      canSelect = false
      view.rerender(<OrganizationInvitations />)
      await waitFor(() => {
        expectAligned(table, count - 1)
      })
    }
  )
})

describe("organization invitation pagination", () => {
  const rows = Array.from({ length: 25 }, (_, index) => ({
    ...invitation,
    id: String(index),
    email: `invitee-${index}@example.com`
  }))

  it("restores URL pagination after invitations load and on popstate", async () => {
    window.history.replaceState({}, "", "?organizationInvitations.page=2")
    invitations = undefined
    const view = render(<OrganizationInvitations />)

    invitations = rows
    view.rerender(<OrganizationInvitations />)
    expect(await screen.findByText("Page 2 of 3")).toBeVisible()

    act(() => {
      window.history.replaceState({}, "", "?organizationInvitations.page=3")
      window.dispatchEvent(new PopStateEvent("popstate"))
    })
    expect(await screen.findByText("Page 3 of 3")).toBeVisible()
  })

  it("keeps a valid page on refetch and clamps to the last page when rows are removed", async () => {
    window.history.replaceState({}, "", "?organizationInvitations.page=3")
    invitations = rows
    const view = render(<OrganizationInvitations />)
    expect(await screen.findByText("Page 3 of 3")).toBeVisible()

    invitations = rows.map((row) => ({
      ...row,
      createdAt: new Date(row.createdAt)
    }))
    view.rerender(<OrganizationInvitations />)
    expect(await screen.findByText("Page 3 of 3")).toBeVisible()

    invitations = rows.slice(0, 15)
    view.rerender(<OrganizationInvitations />)
    expect(await screen.findByText("Page 2 of 2")).toBeVisible()
  })
})

describe("organization member pagination", () => {
  const rows = Array.from({ length: 45 }, (_, index) => ({
    ...member,
    id: `member-${index}`,
    userId: `user-${index}`,
    user: {
      id: `user-${index}`,
      name: `User ${index}`,
      email: `user-${index}@example.com`
    }
  }))

  it("opens the first page after switching to a smaller organization", async () => {
    window.history.replaceState({}, "", "?organizationMembers.page=5")
    membersPending = false
    members = rows
    const view = render(<OrganizationMembers />)
    expect(await screen.findByText("Page 5 of 5")).toBeVisible()

    activeOrganization = { ...organization, id: "other-org" }
    members = rows.slice(0, 25)
    view.rerender(<OrganizationMembers />)
    expect(await screen.findByText("Page 1 of 3")).toBeVisible()
  })
})
