import { type AuthClient, resolveAuthConfig } from "@better-auth-ui/core"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { ComponentProps } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { userEvent } from "vitest/browser"
import { UserButton } from "../src/components/auth/user/user-button"
import { AuthRouterProvider } from "../src/lib/auth/aria"
import "../src/styles/app.css"
import type * as BetterAuthUiReactModule from "@better-auth-ui/react"

const navigate = vi.fn<(options: { to: string }) => void>()

/** Mimics a router link: plain same-origin clicks go to the client router. */
function RouterLink({
  children,
  href,
  onClick,
  ...props
}: ComponentProps<"a"> & { href: string }) {
  return (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        onClick?.(event)
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          new URL(href, window.location.href).origin !== window.location.origin
        ) {
          return
        }
        event.preventDefault()
        navigate({ to: href })
      }}
    >
      {children}
    </a>
  )
}

const config = {
  ...resolveAuthConfig({ authClient: {} as AuthClient, navigate }),
  Link: RouterLink
}
const auth = config.basePaths.auth
const signInPath = `${auth}/${config.viewPaths.auth.signIn}`
const signUpPath = `${auth}/${config.viewPaths.auth.signUp}`
const signOutPath = `${auth}/${config.viewPaths.auth.signOut}`
const settingsPath = `${config.basePaths.settings}/${config.viewPaths.settings.account}`
const externalHref = "https://example.org/docs"

let session: unknown = null
let unmount: (() => void) | undefined

vi.mock("@better-auth-ui/react", async (original) => ({
  ...(await original<typeof BetterAuthUiReactModule>()),
  useAuth: () => config,
  useSession: () => ({ data: session, isPending: false })
}))
vi.mock("@better-auth-ui/react/plugins/multi-session", () => ({
  useSetActiveSession: () => ({ isPending: false })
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
  unmount?.()
})

async function openMenu() {
  const view = render(
    <UserButton
      size="icon"
      links={[
        { href: "/docs", label: "Docs" },
        { href: externalHref, label: "Example docs" }
      ]}
    />
  )
  unmount = view.unmount
  await userEvent.click(
    screen.getByRole("button", { name: config.localization.auth.account })
  )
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

describe("user button links", () => {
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

  it("opens the same link again on a later activation", async () => {
    await openMenu()
    await userEvent.click(menuItem("Docs"))
    await expectMenuClosed()

    await userEvent.click(
      screen.getByRole("button", { name: config.localization.auth.account })
    )
    await screen.findByRole("menu")
    await userEvent.click(menuItem("Docs"))

    await expectMenuClosed()
    expect(navigate).toHaveBeenCalledTimes(2)
    expect(navigate).toHaveBeenNthCalledWith(2, { to: "/docs" })
  })

  it("opens the same link again after a virtual click", async () => {
    await openMenu()
    fireEvent.click(menuItem("Docs"))
    await expectMenuClosed()

    fireEvent.click(
      screen.getByRole("button", { name: config.localization.auth.account })
    )
    await screen.findByRole("menu")
    fireEvent.click(menuItem("Docs"))

    await expectMenuClosed()
    expect(navigate).toHaveBeenCalledTimes(2)
    expect(navigate).toHaveBeenNthCalledWith(2, { to: "/docs" })
  })

  it("navigates after a Space press whose keyup the document missed", async () => {
    await openMenu()
    fireEvent.keyDown(menuItem(config.localization.auth.signIn), { key: " " })
    await expectMenuClosed()
    expect(navigate).toHaveBeenCalledOnce()

    fireEvent.click(
      screen.getByRole("button", { name: config.localization.auth.account })
    )
    await screen.findByRole("menu")
    fireEvent.click(menuItem("Docs"))

    await expectMenuClosed()
    expect(navigate).toHaveBeenCalledTimes(2)
    expect(navigate).toHaveBeenNthCalledWith(2, { to: "/docs" })
  })

  it("keeps the Space guard when another router provider unmounts", async () => {
    const { unmount: unmountOther } = render(
      <AuthRouterProvider>
        <span />
      </AuthRouterProvider>
    )
    await openMenu()
    unmountOther()

    menuItem(config.localization.auth.signIn).focus()
    await userEvent.keyboard(" ")

    await expectMenuClosed()
    expect(navigate).toHaveBeenCalledOnce()
    expect(navigate).toHaveBeenCalledWith({ to: signInPath })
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
})
