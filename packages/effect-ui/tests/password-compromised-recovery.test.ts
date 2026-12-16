import { createAuthClient } from "better-auth/client"
import { emailOTPClient } from "better-auth/client/plugins"
import { Effect, Exit, Redacted } from "effect"
import { describe, expect, test, vi } from "vitest"
import * as sdk from "../src"

const compromised = { code: "PASSWORD_COMPROMISED", message: "stub detail" }
const linkArgs = {
  token: Redacted.make("stub-link-token"),
  newPassword: Redacted.make("stub-password")
}
const otpArgs = {
  email: Redacted.make("stub@example.test"),
  code: Redacted.make("012345"),
  password: linkArgs.newPassword
}

type StubReply = {
  data: { status?: boolean; success?: boolean } | null
  error: unknown
}

const recoveries = [
  {
    kind: "link",
    path: "/api/auth/reset-password",
    confirmation: { status: true },
    legacy: (client: Parameters<typeof sdk.resetPasswordLayer>[0]) =>
      Effect.runPromise(
        sdk.ResetPassword.make(linkArgs).effect.pipe(
          Effect.provide(sdk.resetPasswordLayer(client))
        )
      ),
    detailed: (client: Parameters<typeof sdk.resetPasswordLayer>[0]) =>
      sdk.ResetPasswordDetailed.make(linkArgs).effect.pipe(
        Effect.provide(sdk.resetPasswordDetailedLayer(client))
      ),
    stub: async (reply: StubReply) => {
      const write = vi.fn<() => Promise<StubReply>>().mockResolvedValue(reply)
      const result = await Effect.runPromise(
        sdk.ResetPasswordDetailed.make(linkArgs).effect.pipe(
          Effect.provide(
            sdk.resetPasswordDetailedLayer({ resetPassword: write })
          )
        )
      )
      return { write, result }
    }
  },
  {
    kind: "otp",
    path: "/api/auth/email-otp/reset-password",
    confirmation: { success: true },
    legacy: (client: Parameters<typeof sdk.resetPasswordOtpLayer>[0]) =>
      Effect.runPromise(
        sdk.ResetPasswordOtp.make(otpArgs).effect.pipe(
          Effect.provide(sdk.resetPasswordOtpLayer(client))
        )
      ),
    detailed: (client: Parameters<typeof sdk.resetPasswordOtpLayer>[0]) =>
      sdk.ResetPasswordOtpDetailed.make(otpArgs).effect.pipe(
        Effect.provide(sdk.resetPasswordOtpDetailedLayer(client))
      ),
    stub: async (reply: StubReply) => {
      const write = vi.fn<() => Promise<StubReply>>().mockResolvedValue(reply)
      const result = await Effect.runPromise(
        sdk.ResetPasswordOtpDetailed.make(otpArgs).effect.pipe(
          Effect.provide(
            sdk.resetPasswordOtpDetailedLayer({
              emailOtp: { resetPassword: write }
            })
          )
        )
      )
      return { write, result }
    }
  }
] as const

describe.each(recoveries)(
  "$kind",
  ({ path, confirmation, legacy, detailed, stub }) => {
    test.each([
      ["exact write rejection", compromised, 400, "passwordCompromised"],
      [
        "nested write rejection",
        { error: compromised },
        400,
        "passwordCompromised"
      ],
      ["wrong case", { code: "password_compromised" }, 400, "unconfirmed"],
      ["message only", { message: compromised.code }, 400, "unconfirmed"],
      ["throttling", compromised, 429, "unconfirmed"],
      ["server failure", compromised, 503, "unconfirmed"],
      ["success-channel code", compromised, 200, "unconfirmed"],
      [
        "redirect envelope",
        { ...compromised, redirect: true },
        400,
        "unconfirmed"
      ],
      ["followed redirect", compromised, 400, "unconfirmed", true],
      [
        "redirect success envelope",
        { ...confirmation, redirect: true, code: compromised.code },
        200,
        "unconfirmed"
      ],
      ["confirmation", confirmation, 200, "reset"]
    ] as const)(
      "%s preserves the legacy projection and writes once",
      async (_, payload, status, expected, redirected?: boolean) => {
        const seen: [string | undefined, string][] = []
        const client = createAuthClient({
          baseURL: "https://auth.example.test",
          plugins: [emailOTPClient()],
          fetchOptions: {
            customFetchImpl(input, init) {
              const url = new URL(
                input instanceof globalThis.Request ? input.url : input
              )
              seen.push([init?.method, url.pathname + url.search])
              const response = Response.json(payload, { status })
              if (redirected)
                Object.defineProperty(response, "redirected", { value: true })
              return Promise.resolve(response)
            }
          }
        })
        expect(await legacy(client)).toBe(
          expected === "reset" ? "reset" : "unconfirmed"
        )
        expect(seen.splice(0)).toStrictEqual([["POST", path]])
        expect(await Effect.runPromise(detailed(client))).toBe(expected)
        expect(seen).toStrictEqual([["POST", path]])
      }
    )

    test("an interrupted write cannot settle as compromised", async () => {
      const entered = Promise.withResolvers<AbortSignal>()
      const transport = vi.fn<
        (input: unknown, init?: RequestInit) => Promise<Response>
      >((_input, init) => {
        const signal = init?.signal
        if (!signal) throw new Error("Expected stub AbortSignal")
        const response = new Promise<Response>((resolve) => {
          signal.addEventListener(
            "abort",
            () => {
              resolve(Response.json(compromised, { status: 400 }))
            },
            { once: true }
          )
        })
        entered.resolve(signal)
        return response
      })
      const client = createAuthClient({
        baseURL: "https://auth.example.test",
        plugins: [emailOTPClient()],
        fetchOptions: { customFetchImpl: transport }
      })
      const controller = new AbortController()
      const pending = Effect.runPromiseExit(detailed(client), {
        signal: controller.signal
      })
      const signal = await Promise.race([
        entered.promise,
        pending.then(() => {
          throw new Error("Write settled before reaching the transport")
        })
      ])

      controller.abort()

      expect(signal.aborted).toBe(true)
      expect(Exit.isFailure(await pending)).toBe(true)
      expect(transport).toHaveBeenCalledTimes(1)
    })

    test.each([
      [
        "contradictory reply",
        { data: confirmation, error: compromised },
        "unconfirmed"
      ],
      [
        "returned nested code without status",
        { data: null, error: { error: compromised } },
        "passwordCompromised"
      ],
      [
        "nested redirect envelope",
        { data: null, error: { error: { ...compromised, redirect: true } } },
        "unconfirmed"
      ]
    ] as const)("%s", async (_, reply, expected) => {
      const { write, result } = await stub(reply)
      expect(result).toBe(expected)
      expect(write).toHaveBeenCalledTimes(1)
    })
  }
)
