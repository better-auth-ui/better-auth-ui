import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth"
import { APIError, createAuthMiddleware } from "better-auth/api"
import { Schema } from "effect"
import { AsyncLocalStorage } from "node:async_hooks"
import {
  linkRecoveryProviderPath,
  linkRecoveryResetPath
} from "./fixture-password-recovery-link-request.ts"
import { dispatchFixtureRecovery } from "./fixture-password-recovery.ts"

export type CapturePasswordRecoveryLink = (link: string) => void | Promise<void>

const Phase = Schema.TaggedUnion({
  AwaitingEligibility: {},
  Ineligible: {},
  Eligible: {},
  InvalidMetadata: {},
  Capturing: {},
  Captured: {},
  CaptureRejected: {}
})
type Attempt = { phase: typeof Phase.Type }

type SendResetPassword = NonNullable<
  NonNullable<BetterAuthOptions["emailAndPassword"]>["sendResetPassword"]
>

type LinkOptions = {
  readonly origin: string
  readonly capture: CapturePasswordRecoveryLink
  readonly eligible: (email: string) => boolean
}

export function fixturePasswordRecoveryLink({
  origin,
  capture,
  eligible
}: LinkOptions) {
  const attempts = new AsyncLocalStorage<Attempt>()
  const callbackQuery = `?callbackURL=${encodeURIComponent(linkRecoveryResetPath)}`
  const sendResetPassword: SendResetPassword = async ({ url }) => {
    const attempt = attempts.getStore()
    if (!attempt || !Phase.guards.Eligible(attempt.phase)) {
      return
    }

    attempt.phase = Phase.cases.InvalidMetadata.make({})
    try {
      const destination = new globalThis.URL(url)
      if (
        destination.origin !== origin ||
        destination.username ||
        destination.password ||
        destination.hash ||
        destination.search !== callbackQuery ||
        !/^\/api\/auth\/reset-password\/[^/]+$/u.test(destination.pathname)
      ) {
        return
      }
    } catch {
      return
    }

    // Consume eligibility before invoking private capture, even if it throws.
    attempt.phase = Phase.cases.Capturing.make({})
    try {
      await capture(url)
      attempt.phase = Phase.cases.Captured.make({})
    } catch {
      // Keep the delivery error private; it cannot veto provider acknowledgement.
      attempt.phase = Phase.cases.CaptureRejected.make({})
    }
  }

  const plugin: BetterAuthPlugin = {
    id: "fixture-password-recovery-link-eligibility",
    hooks: {
      before: [
        {
          matcher: ({ path }) => path === linkRecoveryProviderPath,
          handler: createAuthMiddleware((ctx) => {
            const attempt = attempts.getStore()
            const body: unknown = ctx.body
            if (
              !attempt ||
              !Phase.guards.AwaitingEligibility(attempt.phase) ||
              typeof body !== "object" ||
              body === null ||
              !("email" in body) ||
              typeof body.email !== "string"
            ) {
              throw new APIError("BAD_REQUEST")
            }

            const acceptsRecovery = eligible(body.email)
            attempt.phase = acceptsRecovery
              ? Phase.cases.Eligible.make({})
              : Phase.cases.Ineligible.make({})

            return Promise.resolve(
              acceptsRecovery ? undefined : ctx.json({ status: true })
            )
          })
        }
      ]
    }
  }

  return {
    plugin,
    sendResetPassword,
    dispatch: async (run: () => Promise<Response>) => {
      const attempt: Attempt = {
        phase: Phase.cases.AwaitingEligibility.make({})
      }
      const reply = await attempts.run(attempt, () =>
        dispatchFixtureRecovery(run)
      )

      const phase = attempt.phase
      const canAcknowledgeRequest =
        Phase.guards.Ineligible(phase) ||
        Phase.guards.Captured(phase) ||
        Phase.guards.CaptureRejected(phase)
      if (reply.status === 200 && !canAcknowledgeRequest) {
        void reply.body?.cancel().catch(() => undefined)
        return new Response(null, { status: 500 })
      }

      return reply
    }
  }
}
