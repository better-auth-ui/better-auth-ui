import { authQueryKeys } from "@better-auth-ui/core"
import type { AdminUser } from "@better-auth-ui/core/plugins/admin"
import "@testing-library/jest-dom/vitest"
import { QueryClient } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, expect, it, vi } from "vitest"

import { Admin } from "../src/components/auth/admin/admin"
import { AdminUsers } from "../src/components/auth/admin/admin-users"
import { AuthProvider } from "../src/components/auth/auth-provider"
import { adminPlugin } from "../src/lib/auth/admin-plugin"

afterEach(() => {
  vi.restoreAllMocks()
})

const target: AdminUser = {
  id: "target-user",
  name: "Ada Lovelace",
  email: "ada@example.com",
  emailVerified: true,
  role: "user",
  banned: false,
  createdAt: new Date("2026-01-01"),
  updatedAt: new Date("2026-01-01")
}
const session = {
  session: { id: "actor-session" },
  user: { id: "acting-admin", name: "Administrator", role: "admin" }
}

const renderWithAuth = (children: ReactNode) => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity },
      mutations: { retry: false }
    }
  })
  queryClient.setQueryData(authQueryKeys.session, session)
  const authClient = {
    admin: {
      getUser: vi.fn<() => Promise<{ data: AdminUser; error: null }>>(() =>
        Promise.resolve({ data: target, error: null })
      ),
      hasPermission: vi.fn<
        () => Promise<{ data: { success: boolean }; error: null }>
      >(() => Promise.resolve({ data: { success: true }, error: null })),
      listUsers: vi.fn<
        () => Promise<{ data: { users: object[]; total: number }; error: null }>
      >(() =>
        Promise.resolve({ data: { users: [target], total: 1 }, error: null })
      ),
      listUserSessions: vi.fn<
        () => Promise<{ data: { sessions: never[] }; error: null }>
      >(() => Promise.resolve({ data: { sessions: [] }, error: null }))
    },
    getSession: vi.fn<() => Promise<typeof session>>(() =>
      Promise.resolve(session)
    )
  } as unknown as Parameters<typeof AuthProvider>[0]["authClient"]

  return render(
    <AuthProvider
      authClient={authClient}
      navigate={() => {}}
      plugins={[
        adminPlugin({ allowMultipleRoles: false, defaultRole: "user" })
      ]}
      queryClient={queryClient}
    >
      {children}
    </AuthProvider>
  )
}

it("opens the impersonation confirmation from the user actions menu", async () => {
  const user = userEvent.setup()
  renderWithAuth(<AdminUsers />)

  await user.click(await screen.findByRole("button", { name: target.name }))
  await screen.findByRole("textbox", { name: "Name" })
  await user.click(await screen.findByRole("button", { name: "More actions" }))
  const impersonate = await screen.findByRole("menuitem", {
    name: "Impersonate user"
  })
  await vi.waitFor(() => {
    expect(impersonate).not.toHaveAttribute("aria-disabled", "true")
  })
  await user.click(impersonate)

  expect(await screen.findByRole("alertdialog")).toBeVisible()
})

it("renders admin navigation as plain links without Base UI button warnings", async () => {
  const consoleError = vi.spyOn(console, "error")
  const consoleWarn = vi.spyOn(console, "warn")
  renderWithAuth(<Admin view="users" />)

  const navigation = await screen.findByRole("navigation", {
    name: "Administration"
  })
  expect(
    within(navigation).getByRole("link", { name: "Users" })
  ).toHaveAttribute("href", "/admin/users")

  const messages = [...consoleError.mock.calls, ...consoleWarn.mock.calls]
    .flat()
    .map(String)
  expect(
    messages.filter((message) => message.includes("nativeButton"))
  ).toStrictEqual([])
})
