import { type AuthClient, resolveAuthConfig } from "@better-auth-ui/core"
import { cleanup, render, screen, waitFor } from "@solidjs/testing-library"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { userEvent } from "vitest/browser"
import { UserButton } from "../src/components/auth/user/user-button"
import "../src/styles/globals.css"
import type * as BetterAuthUiSolidModule from "@better-auth-ui/solid"

const navigate = vi.fn<(options: { to: string }) => void>()
const config = resolveAuthConfig({ authClient: {} as AuthClient, navigate })
const signInPath = `${config.basePaths.auth}/${config.viewPaths.auth.signIn}`
const sessionState = vi.hoisted(() => ({
  data: null as null | {
    session: { id: string }
    user: { email: string; id: string; image: null; name: string }
  }
}))

vi.mock("@better-auth-ui/solid", async (importOriginal) => ({
  ...(await importOriginal<typeof BetterAuthUiSolidModule>()),
  useAuth: () => config,
  useSession: () => ({ data: sessionState.data, isPending: false })
}))

beforeEach(() => {
  navigate.mockClear()
  sessionState.data = null
})
afterEach(cleanup)

async function openMenu() {
  render(() => <UserButton links={[{ href: "/docs", label: "Docs" }]} />)
  await userEvent.click(await screen.findByRole("button"))
  return screen.findByRole("menuitem", {
    name: config.localization.auth.signIn
  })
}

describe("Solid/Zaidan user button", () => {
  it("navigates when a menu item is chosen with the keyboard", async () => {
    const signIn = await openMenu()
    signIn.focus()
    await userEvent.keyboard("{Enter}")
    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith({ to: signInPath })
    })
  })

  it("navigates custom links when the item is clicked", async () => {
    await openMenu()
    await userEvent.click(screen.getByRole("menuitem", { name: "Docs" }))
    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith({ to: "/docs" })
    })
  })

  it("labels the signed-in menu group with the current user", async () => {
    sessionState.data = {
      session: { id: "session-1" },
      user: {
        email: "ada@example.com",
        id: "user-1",
        image: null,
        name: "Ada Lovelace"
      }
    }
    render(() => <UserButton />)
    await userEvent.click(await screen.findByRole("button"))

    const group = await screen.findByRole("group", { name: /Ada Lovelace/u })
    expect(group).toHaveTextContent("ada@example.com")
    expect(
      screen.getByRole("menuitem", { name: config.localization.auth.signOut })
    ).toBeTruthy()
  })
})
