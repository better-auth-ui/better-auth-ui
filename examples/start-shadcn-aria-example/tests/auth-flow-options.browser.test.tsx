import { authQueryKeys } from "@better-auth-ui/core"
import { QueryClient } from "@tanstack/react-query"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { AuthProvider } from "../src/components/auth/auth-provider"
import { ChangePassword } from "../src/components/auth/settings/security/change-password"
import { PhoneNumberButton } from "../src/components/auth/phone-number/phone-number-button"
import { emailOtpPlugin } from "../src/lib/auth/email-otp-plugin"
import { phoneNumberPlugin } from "../src/lib/auth/phone-number-plugin"
import type { ComponentProps, ReactNode } from "react"

function fixture(children: ReactNode, passwordReset = true) {
  const session = {
    user: { id: "user", email: "user@example.com", name: "User" },
    session: {}
  }
  const requestOtp = vi.fn<() => Promise<{ success: boolean }>>(() =>
    Promise.resolve({
      success: true
    })
  )
  const requestLink = vi.fn<() => Promise<{ status: boolean }>>(() =>
    Promise.resolve({
      status: true
    })
  )
  const client = {
    getSession: () => Promise.resolve(session),
    listAccounts: () => Promise.resolve([{ providerId: "google" }]),
    requestPasswordReset: requestLink,
    emailOtp: { requestPasswordReset: requestOtp }
  } as never
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity },
      mutations: { retry: false }
    }
  })
  queryClient.setQueryData(authQueryKeys.session, session)
  const navigate = vi.fn<(...args: unknown[]) => void>()
  const tree = () => (
    <AuthProvider
      authClient={client}
      queryClient={queryClient}
      navigate={navigate}
      Link={TestLink}
      redirectTo="/invitation?token=abc"
      plugins={[emailOtpPlugin({ passwordReset }), phoneNumberPlugin()]}
    >
      {children}
    </AuthProvider>
  )
  render(tree())
  return { requestOtp, requestLink, navigate, queryClient }
}

afterEach(() => {
  cleanup()
  sessionStorage.clear()
  window.history.replaceState({}, "", "/")
})

async function requestPasswordSetup(otp: boolean) {
  const app = fixture(<ChangePassword />, otp)
  fireEvent.click(
    await screen.findByRole("button", {
      name: otp ? /^send code$/iu : /send reset link/iu
    })
  )
  await waitFor(() => {
    expect(otp ? app.requestOtp : app.requestLink).toHaveBeenCalledOnce()
  })
  return app
}

it("uses the configured password setup delivery (OTP: false)", async () => {
  const app = await requestPasswordSetup(false)
  expect(app.requestOtp).not.toHaveBeenCalled()
  app.queryClient.clear()
})

it("uses the configured password setup delivery (OTP: true)", async () => {
  const app = await requestPasswordSetup(true)
  expect(app.requestLink).not.toHaveBeenCalled()
  await waitFor(() => {
    expect(app.navigate).toHaveBeenCalledWith({
      to: "/auth/reset-password?redirectTo=%2Finvitation%3Ftoken%3Dabc"
    })
  })
  expect(sessionStorage.getItem("better-auth-ui.reset-password-otp")).toBe(
    "user@example.com"
  )
  app.queryClient.clear()
})

it("retains the destination when switching to phone sign-in", () => {
  const app = fixture(<PhoneNumberButton />)
  expect(screen.getByRole("link").getAttribute("href")).toBe(
    "/auth/phone-number?redirectTo=%2Finvitation%3Ftoken%3Dabc"
  )
  app.queryClient.clear()
})

function TestLink({ children, ...props }: ComponentProps<"a">) {
  return <a {...props}>{children}</a>
}
