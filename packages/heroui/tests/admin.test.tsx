import { authQueryKeys } from "@better-auth-ui/core"
import { Dropdown } from "@heroui/react"
import { QueryClient } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { AuthProvider } from "../src/components/auth/auth-provider"
import { adminPlugin, StopImpersonating } from "../src/plugins"
import { AdminUsers } from "../src/plugins/admin"

function renderStopImpersonating(
  session: { session: { impersonatedBy?: string } },
  stopImpersonating = vi.fn<() => Promise<object>>(() => Promise.resolve({}))
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity },
      mutations: { retry: false }
    }
  })
  queryClient.setQueryData(authQueryKeys.session, session)

  const authClient = {
    admin: { stopImpersonating },
    getSession: vi.fn<() => Promise<{ session: { impersonatedBy?: string } }>>(
      () => Promise.resolve(session)
    )
  } as unknown as Parameters<typeof AuthProvider>[0]["authClient"]

  return {
    stopImpersonating,
    ...render(
      <AuthProvider
        authClient={authClient}
        navigate={() => {}}
        plugins={[adminPlugin()]}
        queryClient={queryClient}
      >
        <Dropdown.Menu aria-label="User menu">
          <StopImpersonating />
        </Dropdown.Menu>
      </AuthProvider>
    )
  }
}

function renderAdminUsers(
  permission: (permissions: Record<string, string[]>) => boolean = () => true
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity },
      mutations: { retry: false }
    }
  })
  const session = {
    session: { id: "session-1" },
    user: { id: "admin-1", email: "admin@example.com", name: "Admin" }
  }
  queryClient.setQueryData(authQueryKeys.session, session)
  const hasPermission = vi.fn<
    ({
      permissions
    }: {
      permissions: Record<string, string[]>
    }) => Promise<{ data: { success: boolean }; error: null }>
  >(({ permissions }: { permissions: Record<string, string[]> }) =>
    Promise.resolve({
      data: { success: permission(permissions) },
      error: null
    })
  )
  const listUsers = vi.fn<
    () => Promise<{ data: { users: never[]; total: number }; error: null }>
  >(() =>
    Promise.resolve({
      data: { users: [], total: 0 },
      error: null
    })
  )
  const authClient = {
    admin: { hasPermission, listUsers },
    getSession: vi.fn<
      () => Promise<{
        session: { id: string }
        user: { id: string; email: string; name: string }
      }>
    >(() => Promise.resolve(session))
  } as unknown as Parameters<typeof AuthProvider>[0]["authClient"]

  return {
    hasPermission,
    ...render(
      <AuthProvider
        authClient={authClient}
        navigate={() => {}}
        plugins={[adminPlugin()]}
        queryClient={queryClient}
      >
        <AdminUsers />
      </AuthProvider>
    )
  }
}

describe("adminPlugin", () => {
  it("contributes the localized stop action to the user menu", () => {
    const plugin = adminPlugin({
      localization: { stopImpersonating: "Return to admin" }
    })

    expect(plugin.localization.stopImpersonating).toBe("Return to admin")
    expect(plugin.userMenuItems).toStrictEqual([StopImpersonating])
  })

  it("hides the stop action outside an impersonation session", () => {
    renderStopImpersonating({ session: {} })

    expect(
      screen.queryByRole("menuitem", { name: "Stop impersonating" })
    ).not.toBeInTheDocument()
  })

  it("renders the stop action during impersonation", async () => {
    renderStopImpersonating({
      session: { impersonatedBy: "administrator-id" }
    })

    expect(
      await screen.findByRole("menuitem", { name: "Stop impersonating" })
    ).toBeVisible()
  })

  it("disables the stop action while its mutation is pending", async () => {
    let resolveStopImpersonating: (() => void) | undefined
    const stopImpersonating = vi.fn<() => Promise<object>>(
      () =>
        new Promise<object>((resolve) => {
          resolveStopImpersonating = () => {
            resolve({})
          }
        })
    )
    const user = userEvent.setup()

    renderStopImpersonating(
      { session: { impersonatedBy: "administrator-id" } },
      stopImpersonating
    )
    const action = await screen.findByRole("menuitem", {
      name: "Stop impersonating"
    })

    await user.click(action)

    await waitFor(() => {
      expect(stopImpersonating).toHaveBeenCalledTimes(1)
      expect(action).toHaveAttribute("data-disabled")
    })

    resolveStopImpersonating?.()

    await waitFor(() => {
      expect(action).not.toHaveAttribute("data-disabled")
    })
  })

  it("opens user creation after the client grants permission", async () => {
    const user = userEvent.setup()
    const { hasPermission } = renderAdminUsers()

    await user.click(await screen.findByRole("button", { name: "Create user" }))

    expect(await screen.findByRole("alertdialog")).toBeVisible()
    expect(screen.getByRole("textbox", { name: "Email" })).toBeVisible()
    expect(hasPermission).toHaveBeenCalledWith(
      expect.objectContaining({ permissions: { user: ["create"] } })
    )
  })

  it("creates users without exposing role assignment when it is denied", async () => {
    const user = userEvent.setup()
    renderAdminUsers(
      (permissions) => !permissions["user"]?.includes("set-role")
    )

    await user.click(await screen.findByRole("button", { name: "Create user" }))
    expect(await screen.findByRole("alertdialog")).toBeVisible()

    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "Role" })
      ).not.toBeInTheDocument()
    })
  })
})
