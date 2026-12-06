import { QueryClient } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { AuthProvider } from "../src/components/auth/auth-provider"
import { VerifyEmail } from "../src/components/auth/verify-email"

afterEach(() => {
  sessionStorage.clear()
  vi.restoreAllMocks()
})

it("only waits after a send and keeps the remaining time on remount", async () => {
  const now = Date.now()
  const clock = vi.spyOn(Date, "now").mockReturnValue(now)
  const sendVerificationEmail = vi.fn<
    () => Promise<{ data: Record<string, never>; error: null }>
  >(() => Promise.resolve({ data: {}, error: null }))
  const authClient = {
    getSession: vi.fn<() => Promise<null>>(() => Promise.resolve(null)),
    sendVerificationEmail
  } as unknown as Parameters<typeof AuthProvider>[0]["authClient"]
  const mount = () =>
    render(
      <AuthProvider
        authClient={authClient}
        Link={({ href, children }) => <a href={href}>{children}</a>}
        navigate={vi.fn<() => void>()}
        queryClient={new QueryClient()}
      >
        <VerifyEmail />
      </AuthProvider>
    )
  sessionStorage.setItem("better-auth-ui.verify-email", "ada@example.com")
  const { unmount: closeFirst } = mount()
  fireEvent.click(await screen.findByRole("button", { name: "Resend" }))
  await waitFor(() => {
    expect(sendVerificationEmail).toHaveBeenCalledTimes(1)
  })
  await screen.findByRole("button", { name: /60/u })
  closeFirst()
  clock.mockReturnValue(now + 25_000)
  const { unmount: closeSecond } = mount()
  const waiting = await screen.findByRole<HTMLButtonElement>("button", {
    name: /35/u
  })
  expect(waiting.disabled).toBe(true)
  closeSecond()
  clock.mockReturnValue(now + 61_000)
  const { unmount: closeLast } = mount()
  const ready = await screen.findByRole<HTMLButtonElement>("button", {
    name: "Resend"
  })
  expect(ready.disabled).toBe(false)
  closeLast()
})
