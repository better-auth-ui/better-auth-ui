import { AsyncLocalStorage } from "node:async_hooks"
import type { BetterAuthPlugin } from "better-auth"
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx
} from "better-auth/api"
import {
  disposableEntryEmail,
  emailOtpLoginPath,
  type FixtureEmailOtpEntry
} from "./fixture-email-otp-entry.ts"
import { emailOTP } from "better-auth/plugins"
import type { CaptureAccountEmailChangeOtp } from "./fixture-account-settings.ts"
import type { CapturePasswordRecoveryOtp } from "./fixture-password-recovery.ts"

export const sendVerificationPath = "/email-otp/send-verification-otp"
export const verifyEmailPath = "/email-otp/verify-email"
const verificationPurpose = "email-verification"

// The admission hook runs inside auth.handler. Keep its decision with this one
// response, never with the fixture instance (parallel callers may have sessions).
const verificationDispatch = new AsyncLocalStorage<{ manualEmail?: string }>()

export type CaptureVerificationOtp = (code: string) => void | Promise<void>

type EmailOtpOptions = {
  readonly entry?: FixtureEmailOtpEntry | undefined
  readonly capture?: CaptureVerificationOtp | undefined
  readonly captureRecovery?: CapturePasswordRecoveryOtp | undefined
  readonly accountSettings?:
    | {
        readonly capture?: CaptureAccountEmailChangeOtp | undefined
        readonly verifyCurrentEmail: boolean
      }
    | undefined
}

export function fixtureEmailOtp({
  entry,
  capture,
  captureRecovery,
  accountSettings
}: EmailOtpOptions): BetterAuthPlugin {
  const plugin = emailOTP({
    sendVerificationOnSignUp: entry?.sendVerificationOnSignUp === true,
    ...(entry && {
      otpLength: entry.otpLength ?? 6,
      disableSignUp: entry.disableSignUp !== false,
      overrideDefaultEmailVerification:
        entry.overrideDefaultEmailVerification === true
    }),
    storeOTP: "hashed",
    ...(accountSettings
      ? {
          changeEmail: {
            enabled: true,
            verifyCurrentEmail: accountSettings.verifyCurrentEmail
          }
        }
      : {}),
    async sendVerificationOTP({ type, email, otp }) {
      if (entry && (type === "sign-in" || type === verificationPurpose)) {
        if (!disposableEntryEmail(email)) throw new APIError("FORBIDDEN")
        await entry.receive({ type, email, otp })
        return
      }
      if (type === "change-email") {
        const deliverChange = accountSettings?.capture
        if (!deliverChange) throw new APIError("SERVICE_UNAVAILABLE")

        try {
          await deliverChange({ email, code: otp })
        } catch {
          throw new APIError("SERVICE_UNAVAILABLE")
        }
        return
      }

      let deliver: ((code: string) => void | Promise<void>) | undefined
      if (type === verificationPurpose) {
        deliver = capture
      } else if (type === "forget-password") {
        deliver = captureRecovery
      }
      if (!deliver) {
        return
      }

      try {
        await deliver(otp)
      } catch {
        // Capture is test-only; discard failures without logging or changing the acknowledgement.
      }
    }
  })
  return {
    ...plugin,
    hooks: {
      ...plugin.hooks,
      before: [
        {
          matcher: ({ path }) =>
            path === sendVerificationPath ||
            path === verifyEmailPath ||
            (!!entry && path === emailOtpLoginPath),
          handler: requireOwnVerification(entry)
        }
      ]
    }
  }
}

const requireOwnVerification = (entry: FixtureEmailOtpEntry | undefined) =>
  createAuthMiddleware(async (ctx) => {
    const session = await getSessionFromCtx(ctx, {
      disableCookieCache: true,
      disableRefresh: true
    })
    const input: unknown = ctx.body
    if (
      entry &&
      !session &&
      typeof input === "object" &&
      input !== null &&
      "email" in input &&
      disposableEntryEmail(input.email) &&
      ((ctx.path === emailOtpLoginPath && entry.signIn !== false) ||
        (ctx.path === verifyEmailPath && !("type" in input)) ||
        (ctx.path === sendVerificationPath &&
          "type" in input &&
          ((input.type === "sign-in" && entry.signIn !== false) ||
            input.type === verificationPurpose)))
    ) {
      if (
        ctx.path === verifyEmailPath &&
        entry.overrideDefaultEmailVerification
      ) {
        const dispatch = verificationDispatch.getStore()
        if (dispatch) dispatch.manualEmail = input.email.toLowerCase()
      }
      return
    }
    if (!session || session.session.userId !== session.user.id) {
      throw new APIError("UNAUTHORIZED")
    }
    if (ctx.path === emailOtpLoginPath) throw new APIError("FORBIDDEN")
    if (
      typeof input !== "object" ||
      input === null ||
      !("email" in input) ||
      input.email !== session.user.email ||
      ((ctx.path === sendVerificationPath || "type" in input) &&
        (!("type" in input) || input.type !== verificationPurpose))
    ) {
      throw new APIError("FORBIDDEN")
    }
    // The provider fixes the confirmation purpose and validates/consumes the code.
  })

export async function fixtureVerificationResponse(
  handle: () => Promise<Response>,
  acknowledgement: "success" | "status"
) {
  let headers = new Headers()
  let status = 500
  try {
    const dispatch: { manualEmail?: string } = {}
    const response =
      acknowledgement === "status"
        ? await verificationDispatch.run(dispatch, handle)
        : await handle()
    // Copy the Headers object to preserve separate Set-Cookie fields without
    // reading their values. Never forward provider redirects or payload metadata.
    headers = new Headers(response.headers)
    for (const name of [...headers.keys()]) {
      const preserveCookie =
        name === "set-cookie" && dispatch.manualEmail === undefined
      if (!preserveCookie && name !== "x-retry-after") {
        headers.delete(name)
      }
    }
    headers.set("Cache-Control", "no-store")
    if (response.status === 200 && !response.headers.has("location")) {
      const body: unknown = await response.json()
      if (
        typeof body === "object" &&
        body !== null &&
        (acknowledgement === "success"
          ? "success" in body && body.success === true
          : "status" in body && body.status === true)
      ) {
        if (dispatch.manualEmail !== undefined) {
          const user = "user" in body ? body.user : undefined
          if (
            ("token" in body && body.token != null) ||
            response.headers.has("set-cookie") ||
            !user ||
            typeof user !== "object" ||
            !("emailVerified" in user) ||
            user.emailVerified !== true ||
            !("id" in user) ||
            typeof user.id !== "string" ||
            !user.id.trim() ||
            !("email" in user) ||
            typeof user.email !== "string" ||
            user.email.toLowerCase() !== dispatch.manualEmail
          )
            throw new Error("Unconfirmed verification identity")
          return Response.json(
            {
              status: true,
              user: { id: user.id, email: user.email, emailVerified: true }
            },
            { headers }
          )
        }
        return Response.json({ [acknowledgement]: true }, { headers })
      }
    } else if (response.status >= 400) {
      status = response.status
    }
  } catch {
    // Never surface an exception that could contain a provider response or code.
  }
  headers.set("Cache-Control", "no-store")
  return Response.json(
    { error: "Verification request not confirmed" },
    { status, headers }
  )
}
