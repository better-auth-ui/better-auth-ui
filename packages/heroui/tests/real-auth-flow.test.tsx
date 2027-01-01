import { toast } from "@heroui/react"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAuthClient } from "better-auth/react"
import type { ComponentProps, ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { commands } from "vitest/browser"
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

// These tests run the components against a real Better Auth server (see
// tools/testing/real-auth/backend.ts), so they also catch API drift that
// mocked clients cannot see.

const ada = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  password: "correct horse battery staple"
}

function renderWithRealAuth(
  children: ReactNode,
  plugins: ComponentProps<typeof AuthProvider>["plugins"] = []
) {
  const navigate = vi.fn<(...args: unknown[]) => void>()
  const view = render(
    <AuthProvider
      authClient={createAuthClient({
        ...realAuthClientOptions,
        plugins: [emailOTPClient()]
      })}
      navigate={navigate}
      redirectTo="/dashboard"
      plugins={plugins}
    >
      {children}
    </AuthProvider>
  )
  return { navigate, unmount: view.unmount }
}

beforeEach(() => commands.resetAuth())

afterEach(() => {
  vi.restoreAllMocks()
  sessionStorage.clear()
  window.history.replaceState({}, "", "/")
})

describe("sign-up and sign-in against a real Better Auth server", () => {
  it("signs up a new user and starts a session", async () => {
    const user = userEvent.setup()
    const { navigate } = renderWithRealAuth(<SignUp />)
    await user.type(screen.getByLabelText("Name"), ada.name)
    await user.type(screen.getByLabelText("Email"), ada.email)
    await user.type(screen.getByLabelText("Password"), ada.password)
    await user.click(screen.getByRole("button", { name: "Sign Up" }))

    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith({ to: "/dashboard" })
    })
    expect(await commands.sessionEmail()).toBe(ada.email)
  })

  it("rejects a sign-up with an email that is already registered", async () => {
    await commands.seedUser(ada)
    const toastError = vi.spyOn(toast, "danger").mockReturnValue("test")
    const user = userEvent.setup()
    const { navigate } = renderWithRealAuth(<SignUp />)
    await user.type(screen.getByLabelText("Name"), "Someone Else")
    await user.type(screen.getByLabelText("Email"), ada.email)
    await user.type(screen.getByLabelText("Password"), "another long password")
    await user.click(screen.getByRole("button", { name: "Sign Up" }))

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
    const user = userEvent.setup()
    const { navigate } = renderWithRealAuth(<SignIn />)
    await user.type(screen.getByLabelText("Email"), ada.email)
    const password = screen.getByLabelText("Password")
    await user.type(password, "wrong password")
    await user.click(screen.getByRole("button", { name: "Sign In" }))

    expect(await screen.findByText("Invalid email or password")).toBeVisible()
    expect(await commands.sessionEmail()).toBeNull()

    await user.clear(password)
    await user.type(password, ada.password)
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sign In" })).toBeEnabled()
    })
    await user.click(screen.getByRole("button", { name: "Sign In" }))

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

async function requestCode(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Email"), ada.email)
  await user.click(screen.getByRole("button", { name: "Send code" }))
  await screen.findByRole("button", { name: "Use a different email" })
  const otp = await commands.lastMail(ada.email, "sign-in")
  expect(otp).toMatch(/^\d{6}$/u)
  return otp ?? ""
}

async function typeCode(
  user: ReturnType<typeof userEvent.setup>,
  code: string
) {
  // A complete code submits the form on its own.
  const [firstSlot] = screen.getAllByRole("textbox")
  expect(firstSlot).toBeDefined()
  if (firstSlot) await user.click(firstSlot)
  await user.keyboard(code)
}

describe("emailed codes and links against a real Better Auth server", () => {
  it("signs in with an emailed code", async () => {
    await commands.seedUser(ada)
    const user = userEvent.setup()
    const { navigate } = renderWithRealAuth(<EmailOtp />, [emailOtpPlugin()])
    await typeCode(user, await requestCode(user))

    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith({ to: "/dashboard" })
    })
    expect(await commands.sessionEmail()).toBe(ada.email)
  })

  it("rejects a wrong code without signing in", async () => {
    await commands.seedUser(ada)
    const user = userEvent.setup()
    const { navigate } = renderWithRealAuth(<EmailOtp />, [emailOtpPlugin()])
    const otp = await requestCode(user)
    await typeCode(user, otp === "000000" ? "111111" : "000000")

    expect(await screen.findByText("Invalid OTP")).toBeVisible()
    expect(navigate).not.toHaveBeenCalled()
    expect(await commands.sessionEmail()).toBeNull()
  })

  it("resets a forgotten password with the emailed link", async () => {
    await commands.seedUser(ada)
    const user = userEvent.setup()
    const { navigate: forgotNavigate, unmount } = renderWithRealAuth(
      <ForgotPassword />
    )
    await user.type(screen.getByLabelText("Email"), ada.email)
    await user.click(screen.getByRole("button", { name: "Send reset link" }))
    await waitFor(() => {
      expect(forgotNavigate).toHaveBeenCalledWith({
        to: "/auth/reset-link-sent"
      })
    })

    // The emailed link lands on the reset view with the token in the URL.
    const token = await commands.lastMail(ada.email, "reset-password")
    expect(token).toBeTruthy()
    unmount()
    window.history.replaceState(
      {},
      "",
      `/auth/reset-password?token=${token ?? ""}`
    )
    const newPassword = "a brand new long password"
    const { navigate: resetNavigate } = renderWithRealAuth(<ResetPassword />)
    await user.type(screen.getByLabelText("Password"), newPassword)
    await user.click(screen.getByRole("button", { name: "Reset Password" }))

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
