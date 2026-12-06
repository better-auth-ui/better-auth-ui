import { authQueryKeys } from "@better-auth-ui/core"
import { Button, Dropdown } from "@heroui/react"
import { QueryClient } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"

import { AuthProvider } from "../src/components/auth/auth-provider"
import {
  multiSessionPlugin,
  SwitchAccountSubmenu
} from "../src/plugins/multi-session"

it("opens the switch account submenu in a single popover", async () => {
  const user = userEvent.setup()
  const session = {
    session: { id: "session-1", token: "token-1" },
    user: { id: "user-1", email: "ada@example.com", name: "Ada" }
  }
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity },
      mutations: { retry: false }
    }
  })
  queryClient.setQueryData(authQueryKeys.session, session)
  const authClient = {
    getSession: vi.fn<() => Promise<typeof session>>(() =>
      Promise.resolve(session)
    ),
    multiSession: {
      listDeviceSessions: vi.fn<() => Promise<(typeof session)[]>>(() =>
        Promise.resolve([session])
      )
    }
  } as unknown as Parameters<typeof AuthProvider>[0]["authClient"]

  render(
    <AuthProvider
      authClient={authClient}
      navigate={() => {}}
      plugins={[multiSessionPlugin()]}
      queryClient={queryClient}
    >
      <Dropdown>
        <Button>Open menu</Button>
        <Dropdown.Popover>
          <Dropdown.Menu aria-label="User menu">
            <SwitchAccountSubmenu />
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    </AuthProvider>
  )

  await user.click(screen.getByRole("button", { name: "Open menu" }))
  await user.click(
    await screen.findByRole("menuitem", { name: /switch account/iu })
  )

  await screen.findByRole("menuitem", { name: /add account/iu })
  expect(screen.getAllByRole("menu")).toHaveLength(2)
  expect(screen.getAllByRole("dialog")).toHaveLength(2)
})
