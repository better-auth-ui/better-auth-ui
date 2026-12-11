import "@testing-library/jest-dom/vitest"
import { QueryClient } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { ComponentProps, ReactNode } from "react"
import { toast } from "sonner"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { commands } from "vitest/browser"
import { AuthProvider } from "../src/components/auth/auth-provider"
import { SignIn } from "../src/components/auth/sign-in"
import { SignOut } from "../src/components/auth/sign-out"
import { SignUp } from "../src/components/auth/sign-up"
import { createRealAuthClient } from "./support/real-auth-client"

// These tests run the components against a real Better Auth server (see
// tests/support/auth-backend.ts), so they also catch API drift that hook
// mocks cannot see.

const ada = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  password: "correct horse battery staple"
}

function Link({ children, ...props }: ComponentProps<"a">) {
  return <a {...props}>{children}</a>
}

let unmount: (() => void) | undefined

function renderWithRealAuth(children: ReactNode) {
  const navigate = vi.fn<(...args: unknown[]) => void>()
  const view = render(
    <AuthProvider
      authClient={createRealAuthClient()}
      navigate={navigate}
      Link={Link}
      redirectTo="/dashboard"
      queryClient={
        new QueryClient({
          defaultOptions: {
            queries: { retry: false },
            mutations: { retry: false }
          }
        })
      }
    >
      {children}
    </AuthProvider>
  )
  unmount = view.unmount
  return { navigate }
}

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label, { exact: true }), {
    target: { value }
  })
}

beforeEach(() => commands.resetAuth())

afterEach(() => {
  unmount?.()
  vi.restoreAllMocks()
  sessionStorage.clear()
})

describe("sign-up and sign-in against a real Better Auth server", () => {
  it("signs up a new user and starts a session", async () => {
    const { navigate } = renderWithRealAuth(<SignUp />)
    fill("Name", ada.name)
    fill("Email", ada.email)
    fill("Password", ada.password)
    fireEvent.click(screen.getByRole("button", { name: "Sign Up" }))

    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith({ to: "/dashboard" })
    })
    expect(await commands.sessionEmail()).toBe(ada.email)
  })

  it("rejects a sign-up with an email that is already registered", async () => {
    await commands.seedUser(ada)
    const toastError = vi.spyOn(toast, "error").mockReturnValue("test")
    const { navigate } = renderWithRealAuth(<SignUp />)
    fill("Name", "Someone Else")
    fill("Email", ada.email)
    fill("Password", "another long password")
    fireEvent.click(screen.getByRole("button", { name: "Sign Up" }))

    await waitFor(() => {
      expect(toastError).toHaveBeenCalledWith(
        "User already exists. Use another email."
      )
    })
    expect(navigate).not.toHaveBeenCalled()
    expect(await commands.sessionEmail()).toBeNull()
  })

  it("shows the server's error for a wrong password, then signs in", async () => {
    await commands.seedUser(ada)
    const { navigate } = renderWithRealAuth(<SignIn />)
    fill("Email", ada.email)
    fill("Password", "wrong password")
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }))

    expect(await screen.findByText("Invalid email or password")).toBeVisible()
    expect(await commands.sessionEmail()).toBeNull()

    fill("Password", ada.password)
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sign In" })).toBeEnabled()
    })
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }))

    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith({ to: "/dashboard" })
    })
    expect(await commands.sessionEmail()).toBe(ada.email)
  })

  it("signs out a signed-in user", async () => {
    await commands.seedUser(ada)
    await commands.signInAs(ada)
    expect(await commands.sessionEmail()).toBe(ada.email)

    const { navigate } = renderWithRealAuth(<SignOut />)

    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith({
        to: "/auth/sign-in",
        replace: true
      })
    })
    expect(await commands.sessionEmail()).toBeNull()
  })
})
