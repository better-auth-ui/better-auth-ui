import { resolveAuthConfig, type AuthClient } from "@better-auth-ui/core"
import { adminPlugin as createAdminPlugin } from "@better-auth-ui/core/plugins/admin"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { userEvent } from "vitest/browser"
import { AdminUsers } from "../src/components/auth/admin/admin-users"
import "../src/styles/app.css"
import type * as BetterAuthUiReactModule from "@better-auth-ui/react"
import type * as BetterAuthUiReactPluginsAdminModule from "@better-auth-ui/react/plugins/admin"

const auth = resolveAuthConfig({ authClient: {} as AuthClient })
const plugin = createAdminPlugin()
let permissionPending = true
let listedUsers: object[] = []
vi.mock("@better-auth-ui/react", async (original) => ({
  ...(await original<typeof BetterAuthUiReactModule>()),
  useAuth: () => auth,
  useAuthPlugin: () => plugin,
  useSession: () => ({
    data: { user: { id: "admin", role: "admin" } },
    isPending: false
  })
}))
vi.mock("@better-auth-ui/react/plugins/admin", async (original) => ({
  ...(await original<typeof BetterAuthUiReactPluginsAdminModule>()),
  useAdminPermission: () => ({
    data: { success: true },
    isPending: permissionPending
  }),
  useAdminUsers: () => ({
    data: { users: listedUsers, total: listedUsers.length },
    isPending: false
  }),
  useAdminUser: () => ({ data: undefined, isPending: false }),
  useAdminUserSessions: () => ({ data: [], isPending: false })
}))
beforeEach(() => {
  permissionPending = true
  listedUsers = []
})
afterEach(cleanup)

it("keeps named columns mounted while admin permissions load and when no users match", async () => {
  const client = new QueryClient()
  const view = render(
    <QueryClientProvider client={client}>
      <AdminUsers />
    </QueryClientProvider>
  )
  const grid = await screen.findByRole("grid", {
    name: plugin.localization.users
  })
  expect(grid.querySelectorAll("thead th")).toHaveLength(4)
  expect(grid.textContent).toContain(plugin.localization.name)
  expect(grid.querySelectorAll("tbody tr")).toHaveLength(5)
  permissionPending = false
  view.rerender(
    <QueryClientProvider client={client}>
      <AdminUsers />
    </QueryClientProvider>
  )
  await waitFor(() => {
    expect(
      screen
        .getByRole("grid", { name: plugin.localization.users })
        .querySelectorAll("tbody tr")
    ).toHaveLength(1)
  })
  expect(
    screen
      .getByRole("grid", { name: plugin.localization.users })
      .querySelectorAll("thead th")
  ).toHaveLength(4)
})

it("opens the inspector once from a row click or the name button", async () => {
  permissionPending = false
  listedUsers = [
    {
      id: "user-1",
      name: "Ada Lovelace",
      email: "ada@example.com",
      emailVerified: true,
      role: "user",
      banned: false,
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-01")
    }
  ]
  const onSelectedUserIdChange = vi.fn<(userId: string | undefined) => void>()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AdminUsers onSelectedUserIdChange={onSelectedUserIdChange} />
    </QueryClientProvider>
  )

  await userEvent.click(await screen.findByText("ada@example.com"))
  expect(onSelectedUserIdChange.mock.calls).toStrictEqual([["user-1"]])

  onSelectedUserIdChange.mockClear()
  await userEvent.click(screen.getByRole("button", { name: "Ada Lovelace" }))
  expect(onSelectedUserIdChange.mock.calls).toStrictEqual([["user-1"]])
})
