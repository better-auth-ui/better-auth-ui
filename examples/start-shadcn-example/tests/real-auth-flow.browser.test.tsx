import "@testing-library/jest-dom/vitest"
import { QueryClient } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ComponentProps, ReactNode } from "react"
import { createAuthClient } from "better-auth/react"
import { toast } from "sonner"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { commands } from "vitest/browser"
import { AuthProvider } from "../src/components/auth/auth-provider"
import { Auth } from "../src/components/auth/auth"
import { SignUp } from "../src/components/auth/sign-up"
import { EmailOtp } from "../src/components/auth/email-otp/email-otp"
import { ForgotPassword } from "../src/components/auth/forgot-password"
import { ResetPassword } from "../src/components/auth/reset-password"
import { emailOtpPlugin } from "../src/lib/auth/email-otp-plugin"
import { emailOTPClient } from "better-auth/client/plugins"
import { realAuthClientOptions } from "../../../tools/testing/real-auth/fetch"

// These tests run the components against a real Better Auth server (see
// tools/testing/real-auth/backend.ts), so they also catch API drift that hook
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

function renderWithRealAuth(
  children: ReactNode,
  plugins: ComponentProps<typeof AuthProvider>["plugins"] = [],
  redirectTo = "/dashboard"
) {
  const navigate = vi.fn<(...args: unknown[]) => void>()
  const view = render(
    <AuthProvider
      authClient={createAuthClient({
        ...realAuthClientOptions,
        plugins: plugins.length > 0 ? [emailOTPClient()] : []
      })}
      navigate={navigate}
      Link={Link}
      redirectTo={redirectTo}
      plugins={plugins}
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
  window.history.replaceState({}, "", "/")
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
    const { navigate } = renderWithRealAuth(<Auth path="sign-in" />, [], "/")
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
      expect(navigate).toHaveBeenCalledWith({ to: "/" })
    })
    expect(await commands.sessionEmail()).toBe(ada.email)
  })

  it("signs out a signed-in user", async () => {
    await commands.seedUser(ada)
    await commands.signInAs(ada)
    expect(await commands.sessionEmail()).toBe(ada.email)

    const { navigate } = renderWithRealAuth(<Auth path="sign-out" />, [], "/")

    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith({
        to: "/auth/sign-in",
        replace: true
      })
    })
    expect(await commands.sessionEmail()).toBeNull()
  })
})

describe("emailed codes and links against a real Better Auth server", () => {
  it("signs in with an emailed code", async () => {
    await commands.seedUser(ada)
    const user = userEvent.setup()
    const { navigate } = renderWithRealAuth(<EmailOtp />, [emailOtpPlugin()])
    fill("Email", ada.email)
    await user.click(screen.getByRole("button", { name: "Send code" }))

    const code = await screen.findByRole("textbox", { name: "Code" })
    const otp = await commands.lastMail(ada.email, "sign-in")
    expect(otp).toMatch(/^\d{6}$/u)
    // A complete code submits the form on its own.
    await user.type(code, otp ?? "")

    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith({ to: "/dashboard" })
    })
    expect(await commands.sessionEmail()).toBe(ada.email)
  })

  it("rejects a wrong code without signing in", async () => {
    await commands.seedUser(ada)
    const user = userEvent.setup()
    const { navigate } = renderWithRealAuth(<EmailOtp />, [emailOtpPlugin()])
    fill("Email", ada.email)
    await user.click(screen.getByRole("button", { name: "Send code" }))

    const otp = await commands.lastMail(ada.email, "sign-in")
    const wrong = otp === "000000" ? "111111" : "000000"
    await user.type(await screen.findByRole("textbox", { name: "Code" }), wrong)

    expect(await screen.findByText("Invalid OTP")).toBeVisible()
    expect(navigate).not.toHaveBeenCalled()
    expect(await commands.sessionEmail()).toBeNull()
  })

  it("resets a forgotten password with the emailed link", async () => {
    await commands.seedUser(ada)
    const { navigate: forgotNavigate } = renderWithRealAuth(<ForgotPassword />)
    fill("Email", ada.email)
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }))
    await waitFor(() => {
      expect(forgotNavigate).toHaveBeenCalledWith({
        to: "/auth/reset-link-sent"
      })
    })

    // The emailed link lands on the reset view with the token in the URL.
    const token = await commands.lastMail(ada.email, "reset-password")
    expect(token).toBeTruthy()
    unmount?.()
    window.history.replaceState(
      {},
      "",
      `/auth/reset-password?token=${token ?? ""}`
    )
    const newPassword = "a brand new long password"
    const { navigate: resetNavigate } = renderWithRealAuth(<ResetPassword />)
    fill("Password", newPassword)
    fireEvent.click(screen.getByRole("button", { name: "Reset Password" }))

    await waitFor(() => {
      expect(resetNavigate).toHaveBeenCalledWith({
        to: "/auth/sign-in?redirectTo=%2Fdashboard"
      })
    })
    expect(await commands.passwordWorks(ada)).toBe(false)
    expect(
      await commands.passwordWorks({ ...ada, password: newPassword })
    ).toBe(true)
  })
})
