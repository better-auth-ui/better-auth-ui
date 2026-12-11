import "@testing-library/jest-dom/vitest"
import { render, screen, waitFor } from "@solidjs/testing-library"
import { QueryClient } from "@tanstack/solid-query"
import { createAuthClient } from "better-auth/solid"
import type { ComponentProps, JSX } from "solid-js"
import { toast } from "solid-sonner"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { commands, userEvent } from "vitest/browser"
import { emailOTPClient } from "better-auth/client/plugins"
import { realAuthClientOptions } from "../../../tools/testing/real-auth/fetch"
import { AuthProvider } from "../src/components/auth/auth-provider"
import { EmailOtp } from "../src/components/auth/email-otp/email-otp"
import { ForgotPassword } from "../src/components/auth/forgot-password"
import { ResetPassword } from "../src/components/auth/reset-password"
import { SignIn } from "../src/components/auth/sign-in"
import { SignOut } from "../src/components/auth/sign-out"
import { SignUp } from "../src/components/auth/sign-up"
import { emailOtpPlugin } from "../src/lib/auth/email-otp-plugin"
// The code field needs the real styles: unstyled, its input has no height
// and the browser cannot type into it.
import "../src/styles/globals.css"

// These tests run the components against a real Better Auth server (see
// tools/testing/real-auth/backend.ts), so they also catch API drift that
// mocked clients cannot see.

const ada = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  password: "correct horse battery staple"
}

let unmount: (() => void) | undefined

function renderWithRealAuth(
  children: () => JSX.Element,
  plugins: ComponentProps<typeof AuthProvider>["plugins"] = []
) {
  const navigate = vi.fn<(...args: unknown[]) => void>()
  const view = render(() => (
    <AuthProvider
      authClient={createAuthClient({
        ...realAuthClientOptions,
        plugins: [emailOTPClient()]
      })}
      navigate={navigate}
      redirectTo="/dashboard"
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
  ))
  unmount = view.unmount
  return { navigate }
}

async function fill(label: string, value: string) {
  await userEvent.fill(screen.getByLabelText(label, { exact: true }), value)
}

async function click(name: string) {
  await userEvent.click(screen.getByRole("button", { name }))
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
    const { navigate } = renderWithRealAuth(() => <SignUp />)
    await fill("Name", ada.name)
    await fill("Email", ada.email)
    await fill("Password", ada.password)
    await click("Sign Up")

    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith({ to: "/dashboard" })
    })
    expect(await commands.sessionEmail()).toBe(ada.email)
  })

  it("rejects a sign-up with an email that is already registered", async () => {
    await commands.seedUser(ada)
    const toastError = vi.spyOn(toast, "error").mockReturnValue("test")
    const { navigate } = renderWithRealAuth(() => <SignUp />)
    await fill("Name", "Someone Else")
    await fill("Email", ada.email)
    await fill("Password", "another long password")
    await click("Sign Up")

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
    const { navigate } = renderWithRealAuth(() => <SignIn />)
    await fill("Email", ada.email)
    await fill("Password", "wrong password")
    await click("Sign In")

    expect(await screen.findByText("Invalid email or password")).toBeVisible()
    expect(await commands.sessionEmail()).toBeNull()

    await fill("Password", ada.password)
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sign In" })).toBeEnabled()
    })
    await click("Sign In")

    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith({ to: "/dashboard" })
    })
    expect(await commands.sessionEmail()).toBe(ada.email)
  })

  it("signs out a signed-in user", async () => {
    await commands.seedUser(ada)
    await commands.signInAs(ada)
    expect(await commands.sessionEmail()).toBe(ada.email)

    const { navigate } = renderWithRealAuth(() => <SignOut />)

    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith({
        to: "/auth/sign-in",
        replace: true
      })
    })
    expect(await commands.sessionEmail()).toBeNull()
  })
})

async function requestCode() {
  await fill("Email", ada.email)
  await click("Send code")
  await screen.findByRole("textbox", { name: "Code" })
  const otp = await commands.lastMail(ada.email, "sign-in")
  expect(otp).toMatch(/^\d{6}$/u)
  return otp ?? ""
}

async function typeCode(code: string) {
  // A complete code submits the form on its own.
  await userEvent.type(screen.getByRole("textbox", { name: "Code" }), code)
}

describe("emailed codes and links against a real Better Auth server", () => {
  it("signs in with an emailed code", async () => {
    await commands.seedUser(ada)
    const { navigate } = renderWithRealAuth(
      () => <EmailOtp />,
      [emailOtpPlugin()]
    )
    await typeCode(await requestCode())

    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith({ to: "/dashboard" })
    })
    expect(await commands.sessionEmail()).toBe(ada.email)
  })

  it("rejects a wrong code without signing in", async () => {
    await commands.seedUser(ada)
    const { navigate } = renderWithRealAuth(
      () => <EmailOtp />,
      [emailOtpPlugin()]
    )
    const otp = await requestCode()
    await typeCode(otp === "000000" ? "111111" : "000000")

    expect(await screen.findByText("Invalid OTP")).toBeVisible()
    expect(navigate).not.toHaveBeenCalled()
    expect(await commands.sessionEmail()).toBeNull()
  })

  it("resets a forgotten password with the emailed link", async () => {
    await commands.seedUser(ada)
    const { navigate: forgotNavigate } = renderWithRealAuth(() => (
      <ForgotPassword />
    ))
    await fill("Email", ada.email)
    await click("Send reset link")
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
    const { navigate: resetNavigate } = renderWithRealAuth(() => (
      <ResetPassword />
    ))
    await fill("Password", newPassword)
    await click("Reset Password")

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

  it("sends a reset link without a token back to sign-in", () => {
    const toastError = vi.spyOn(toast, "error").mockReturnValue("test")
    window.history.replaceState({}, "", "/auth/reset-password")
    const { navigate } = renderWithRealAuth(() => <ResetPassword />)

    expect(toastError).toHaveBeenCalledWith("Invalid reset password token")
    expect(navigate).toHaveBeenCalledWith({
      to: "/auth/sign-in?redirectTo=%2Fdashboard"
    })
  })
})
