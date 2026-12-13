import { validateEmailAddress } from "@better-auth-ui/core"
import {
  createSiweMessage,
  type siwePlugin
} from "@better-auth-ui/core/plugins/siwe"
import { Schema } from "effect"

const Verified = Schema.is(
  Schema.Struct({
    success: Schema.Literal(true),
    token: Schema.NonEmptyString,
    user: Schema.Struct({
      id: Schema.NonEmptyString,
      walletAddress: Schema.String,
      chainId: Schema.Number
    })
  })
)

const Fresh = Schema.is(
  Schema.Struct({
    error: Schema.Null,
    data: Schema.Struct({
      session: Schema.Struct({
        token: Schema.NonEmptyString,
        userId: Schema.NonEmptyString
      }),
      user: Schema.Struct({ id: Schema.NonEmptyString })
    })
  })
)

type Fetch = { signal: AbortSignal; throw: true }

export type SiweClient = {
  siwe: {
    nonce: (input: undefined, options: Fetch) => Promise<{ nonce: string }>
    verify: (input: {
      message: string
      signature: string
      email?: string
      fetchOptions: Fetch
    }) => Promise<unknown>
  }
  getSession: (input: {
    query: { disableCookieCache: true; disableRefresh: true }
    fetchOptions: { signal: AbortSignal; throw: false }
  }) => Promise<unknown>
}

export async function signInSiwe(
  client: SiweClient,
  {
    options,
    email,
    signal
  }: {
    options: ReturnType<typeof siwePlugin>
    email: string
    signal: AbortSignal
  }
): Promise<"SignedIn" | "Cancelled" | "Unavailable"> {
  const value = options.email === "none" ? "" : email.trim()
  if (
    validateEmailAddress(value, {
      invalidMessage: "invalid",
      ...(options.email === "required" && { requiredMessage: "required" })
    })
  ) {
    return "Unavailable"
  }

  try {
    signal.throwIfAborted()
    const wallet = await options.connector.connect()
    signal.throwIfAborted()
    const fetchOptions = {
      signal,
      throw: true,
      retry: 0,
      cache: "no-store",
      redirect: "error",
      mode: "same-origin"
    } as const
    const { nonce } = await client.siwe.nonce(undefined, fetchOptions)
    signal.throwIfAborted()
    if (!nonce) return "Unavailable"
    const message = createSiweMessage({
      ...wallet,
      domain: options.domain,
      uri: options.uri,
      nonce,
      ...(options.statement !== undefined && { statement: options.statement })
    })
    const signature = await options.connector.signMessage({
      address: wallet.address,
      message
    })
    signal.throwIfAborted()
    const verified = await client.siwe.verify({
      message,
      signature,
      ...(value && { email: value }),
      fetchOptions
    })
    signal.throwIfAborted()
    if (
      !Verified(verified) ||
      verified.user.walletAddress.toLowerCase() !==
        wallet.address.toLowerCase() ||
      verified.user.chainId !== wallet.chainId
    )
      return "Unavailable"

    const fresh = await client.getSession({
      query: { disableCookieCache: true, disableRefresh: true },
      fetchOptions: { ...fetchOptions, throw: false }
    })
    signal.throwIfAborted()
    return Fresh(fresh) &&
      fresh.data.session.token === verified.token &&
      fresh.data.session.userId === verified.user.id &&
      fresh.data.user.id === verified.user.id
      ? "SignedIn"
      : "Unavailable"
  } catch (error) {
    return signal.aborted ||
      (typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === 4001)
      ? "Cancelled"
      : "Unavailable"
  }
}
