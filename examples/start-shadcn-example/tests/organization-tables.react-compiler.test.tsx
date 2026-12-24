import { type AuthClient, resolveAuthConfig } from "@better-auth-ui/core"
import { organizationPlugin } from "@better-auth-ui/core/plugins/organization"
import type * as BetterAuthUiReactModule from "@better-auth-ui/react"
import type * as ReactTableModule from "@tanstack/react-table"
import "@testing-library/jest-dom/vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useMemo } from "react"
import { afterEach, expect, it, vi } from "vitest"
import { OrganizationInvitations } from "../src/components/auth/organization/organization-invitations"
import { OrganizationMembers } from "../src/components/auth/organization/organization-members"

const plugin = organizationPlugin()
const config = resolveAuthConfig({ authClient: {} as AuthClient })
const emails = Array.from(
  { length: 12 },
  (_, index) => `user-${String(index + 1).padStart(2, "0")}@example.com`
)

// React Query keeps results referentially stable between renders. The mocks do
// the same, because a new object would hide stale compiler caches.
const queries = {
  activeOrganization: {
    data: { id: "org", name: "Acme", slug: "acme" },
    isPending: false
  },
  activeMemberRole: { data: { role: "owner" } },
  invitations: {
    data: emails.map((email, index) => ({
      id: email,
      organizationId: "org",
      email,
      role: "member",
      status: "pending",
      createdAt: new Date(2026, 0, index + 1)
    })),
    isPending: false
  },
  members: {
    data: {
      members: emails.map((email) => ({
        id: email,
        organizationId: "org",
        role: "member",
        userId: email,
        user: { id: email, email }
      })),
      total: emails.length
    },
    isPending: false
  },
  permission: { data: { success: true }, isPending: false },
  roles: { data: undefined },
  session: { data: { user: { id: "viewer" } } },
  teams: { data: [], isPending: false }
}
const mutation = {
  mutate: vi.fn<(...args: unknown[]) => unknown>(),
  mutateAsync: vi.fn<(...args: unknown[]) => unknown>(),
  isPending: false
}

// TanStack Table 9.3 memoizes the merged options, so `useAppTable` returns the
// same table until the options or the selected state change. Older versions
// return a new table on every render. Test the stricter behavior.
vi.mock("@tanstack/react-table", async (importOriginal) => {
  const actual = await importOriginal<typeof ReactTableModule>()
  return {
    ...actual,
    createTableHook: (defaults: object) => ({
      createAppColumnHelper: actual.createColumnHelper,
      useAppTable: (
        options: object,
        selector?: Parameters<typeof actual.useTable>[1]
      ) =>
        actual.useTable(
          useMemo(
            () =>
              ({ ...defaults, ...options }) as Parameters<
                typeof actual.useTable
              >[0],
            [options]
          ),
          selector
        )
    })
  }
})
vi.mock("../src/lib/auth/organization-plugin", () => ({
  organizationPlugin: Object.assign(() => plugin, { id: "organization" })
}))
vi.mock("@better-auth-ui/react", async (importOriginal) => ({
  ...(await importOriginal<typeof BetterAuthUiReactModule>()),
  useAuth: () => config,
  useAuthPlugin: () => plugin,
  useSession: () => queries.session
}))
vi.mock("@better-auth-ui/react/plugins/organization", () => ({
  useActiveOrganization: () => queries.activeOrganization,
  useActiveMemberRole: () => queries.activeMemberRole,
  useHasPermission: () => queries.permission,
  useListOrganizationMembers: () => queries.members,
  useListOrganizationInvitations: () => queries.invitations,
  useListUserTeams: () => queries.teams,
  useListRoles: () => queries.roles,
  useListTeams: () => queries.teams,
  useCancelInvitation: () => mutation,
  useInviteMember: () => mutation,
  useRemoveMember: () => mutation,
  useUpdateMemberRole: () => mutation,
  useLeaveOrganization: () => mutation
}))

afterEach(() => {
  window.localStorage.clear()
  window.history.replaceState({}, "", "/")
})

it.each([
  ["members", OrganizationMembers, plugin.localization.member],
  ["invitations", OrganizationInvitations, config.localization.auth.email]
])(
  "updates the %s table after paging, sorting, and searching",
  async (_name, Component, sortLabel) => {
    const user = userEvent.setup()
    render(<Component />)

    await screen.findByText("user-01@example.com")
    expect(screen.queryByText("user-12@example.com")).toBeNull()

    await user.click(
      screen.getByRole("button", { name: plugin.localization.nextPage })
    )
    await screen.findByText("user-12@example.com")
    expect(screen.queryByText("user-01@example.com")).toBeNull()

    // Sorting returns to the first page, and the second click is descending.
    const sortButton = screen.getByRole("button", {
      name: new RegExp(`^${sortLabel}`, "u")
    })
    await user.click(sortButton)
    await screen.findByText("user-01@example.com")
    await user.click(sortButton)
    await waitFor(() => {
      expect(screen.getAllByText(/^user-\d+@/u)[0]).toHaveTextContent(
        "user-12@example.com"
      )
    })

    await user.type(screen.getByRole("searchbox"), "user-05")
    await waitFor(() => {
      expect(screen.getAllByText(/^user-\d+@/u)).toHaveLength(1)
    })
    expect(screen.getByText("user-05@example.com")).toBeInTheDocument()
  }
)
