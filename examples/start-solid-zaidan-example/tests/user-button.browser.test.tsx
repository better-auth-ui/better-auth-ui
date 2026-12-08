import { type AuthClient, resolveAuthConfig } from "@better-auth-ui/core"
import { AuthProvider } from "@better-auth-ui/solid"
import { cleanup, render, screen, waitFor } from "@solidjs/testing-library"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { userEvent } from "vitest/browser"
import { UserButton } from "../src/components/auth/user/user-button"
import "../src/styles/globals.css"
import type * as BetterAuthUiSolidModule from "@better-auth-ui/solid"

const navigate = vi.fn<(options: { to: string }) => void>()
const config = resolveAuthConfig({ authClient: {} as AuthClient, navigate })
const auth = config.basePaths.auth
const signInPath = `${auth}/${config.viewPaths.auth.signIn}`
const signUpPath = `${auth}/${config.viewPaths.auth.signUp}`
const signOutPath = `${auth}/${config.viewPaths.auth.signOut}`
const settingsPath = `${config.basePaths.settings}/${config.viewPaths.settings.account}`
const externalHref = "https://example.org/docs"

let session: unknown = null

vi.mock("@better-auth-ui/solid", async (importOriginal) => ({
  ...(await importOriginal<typeof BetterAuthUiSolidModule>()),
  useAuth: () => config,
  useSession: () => ({
    get data() {
      return session
    },
    isPending: false
  })
}))

// Block every link's browser navigation so the test page stays put, and
// record the links whose clicks app code left to the browser.
const nativeNavigations: string[] = []
function interceptLinkClick(event: MouseEvent) {
  const anchor = event
    .composedPath()
    .find((target) => target instanceof HTMLAnchorElement)
  if (!anchor) return

  let handledByApp = false
  event.preventDefault()
  Object.defineProperty(event, "defaultPrevented", {
    get: () => handledByApp
  })
  event.preventDefault = () => {
    handledByApp = true
  }
  setTimeout(() => {
    if (!handledByApp) nativeNavigations.push(anchor.href)
  }, 0)
}

beforeEach(() => {
  navigate.mockClear()
  nativeNavigations.length = 0
  session = null
  window.addEventListener("click", interceptLinkClick, true)
})
afterEach(() => {
  window.removeEventListener("click", interceptLinkClick, true)
  cleanup()
})

async function openMenu() {
  // `AuthLink` reads the provider context, so render a real provider.
  render(() => (
    <AuthProvider authClient={{} as AuthClient} navigate={navigate}>
      <UserButton
        links={[
          { href: "/docs", label: "Docs" },
          { href: externalHref, label: "Example docs" }
        ]}
      />
    </AuthProvider>
  ))
  await userEvent.click(await screen.findByRole("button"))
  return screen.findByRole("menu")
}

function menuItem(name: string) {
  return screen.getByRole("menuitem", { name })
}

async function expectMenuClosed() {
  await waitFor(() => {
    expect(screen.queryByRole("menu")).toBeNull()
  })
}

describe("Solid/Zaidan user button links", () => {
  it("renders navigation items as links", async () => {
    await openMenu()

    const links: [name: string, href: string][] = [
      ["Docs", "/docs"],
      ["Example docs", externalHref],
      [config.localization.auth.signIn, signInPath],
      [config.localization.auth.signUp, signUpPath]
    ]
    for (const [name, href] of links) {
      const item = menuItem(name)
      expect(item.tagName).toBe("A")
      expect(item.getAttribute("href")).toBe(href)
    }
  })

  it("navigates once with Enter and closes the menu", async () => {
    await openMenu()
    menuItem(config.localization.auth.signIn).focus()
    await userEvent.keyboard("{Enter}")

    await expectMenuClosed()
    expect(navigate).toHaveBeenCalledOnce()
    expect(navigate).toHaveBeenCalledWith({ to: signInPath })
    expect(nativeNavigations).toStrictEqual([])
  })

  it("routes a plain click once through the client router", async () => {
    await openMenu()
    await userEvent.click(menuItem("Docs"))

    await expectMenuClosed()
    expect(navigate).toHaveBeenCalledOnce()
    expect(navigate).toHaveBeenCalledWith({ to: "/docs" })
    expect(nativeNavigations).toStrictEqual([])
  })

  it("lets the browser load external links", async () => {
    await openMenu()
    await userEvent.click(menuItem("Example docs"))

    await expectMenuClosed()
    expect(navigate).not.toHaveBeenCalled()
    await waitFor(() => {
      expect(nativeNavigations).toStrictEqual([externalHref])
    })
  })

  it("links Settings and Sign out for signed-in users", async () => {
    session = {
      session: { id: "session" },
      user: { id: "user", name: "Ada", email: "ada@example.com" }
    }
    await openMenu()

    expect(
      menuItem(config.localization.auth.signOut).getAttribute("href")
    ).toBe(signOutPath)

    menuItem(config.localization.settings.settings).focus()
    await userEvent.keyboard(" ")

    await expectMenuClosed()
    expect(navigate).toHaveBeenCalledOnce()
    expect(navigate).toHaveBeenCalledWith({ to: settingsPath })
  })

  it("labels the signed-in menu group with the current user", async () => {
    session = {
      session: { id: "session-1" },
      user: {
        email: "ada@example.com",
        id: "user-1",
        image: null,
        name: "Ada Lovelace"
      }
    }
    await openMenu()

    const group = await screen.findByRole("group", { name: /Ada Lovelace/u })
    expect(group).toHaveTextContent("ada@example.com")
    expect(menuItem(config.localization.auth.signOut)).toBeTruthy()
  })
})
