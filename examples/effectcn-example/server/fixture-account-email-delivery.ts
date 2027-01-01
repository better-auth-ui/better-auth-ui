import { AsyncLocalStorage } from "node:async_hooks"
import type { CaptureAccountEmailChangeOtp } from "./fixture-account-settings.ts"

export function fixtureAccountEmailDelivery(
  receiver?: CaptureAccountEmailChangeOtp
) {
  const attempts = new AsyncLocalStorage<{ failed: boolean }>()
  const capture: CaptureAccountEmailChangeOtp = async (message) => {
    const attempt = attempts.getStore()
    if (!attempt || !receiver) throw new Error("Private delivery unavailable")

    try {
      await receiver(message)
    } catch {
      // Better Auth catches delivery exceptions, even when it awaits the callback.
      attempt.failed = true
    }
  }

  async function dispatch(
    input: Request,
    provider: (request: Request) => Promise<Response>
  ) {
    if (
      new URL(input.url).pathname !== "/api/auth/email-otp/request-email-change"
    )
      return provider(input)
    if (!receiver) return new Response(null, { status: 503 })

    const attempt = { failed: false }
    const reply = await attempts.run(attempt, () => provider(input))
    return attempt.failed ? new Response(null, { status: 503 }) : reply
  }

  return { capture, dispatch }
}
