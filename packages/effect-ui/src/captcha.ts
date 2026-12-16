import { Redacted } from "effect"
import type { Component, Mount } from "effect/ui"

export type CaptchaTake = () =>
  | { readonly response: Redacted.Redacted; readonly reset: () => void }
  | undefined

export type CaptchaBinding = {
  readonly widget: () => Mount.Issued<Component.Noop, never, HTMLDivElement>
  readonly take: CaptchaTake
}

export async function withCaptcha<
  P extends { fetchOptions?: object | undefined },
  A
>(
  take: CaptchaTake | undefined,
  params: P & {
    fetchOptions?: (object & { headers?: HeadersInit | undefined }) | undefined
  },
  send: (input: P) => Promise<A>
): Promise<A> {
  if (!take) return send(params)

  const challenge = take()
  if (!challenge) throw new Error("CAPTCHA required")

  try {
    const token = Redacted.value(challenge.response).trim()
    if (!token) throw new Error("CAPTCHA required")

    const options = params.fetchOptions
    const existing = options?.headers
    const headers = new Headers(existing)
    headers.set("x-captcha-response", token)

    const updated =
      existing instanceof Headers ? headers : Object.fromEntries(headers)

    return await send({
      ...params,
      fetchOptions: { ...options, headers: updated }
    })
  } finally {
    challenge.reset()
  }
}
