import { betterAuth } from "better-auth"
import { memoryAdapter } from "better-auth/adapters/memory"
import { createAuthClient } from "better-auth/client"
import { emailOTPClient } from "better-auth/client/plugins"
import { emailOTP } from "better-auth/plugins"
import { Array, Context, Effect, Layer, Option, Redacted } from "effect"
import { expect, test } from "vitest"
import { accountSettingsLayer } from "../src/account-settings"
import {
  RequestCurrentAddressOtp,
  RequestNewAddressOtp,
  ConfirmNewAddressOtp,
  emailOtpChangeAddressLayer
} from "../src/email-otp-change-address"

const baseURL = "https://auth.example.test"
const currentAddress = "old@example.test"
const nextAddress = "new@example.test"
const newEmail = Redacted.make(nextAddress)
const user = { id: "owner", email: currentAddress, emailVerified: true }
const session = { id: "session", userId: user.id }
const read = "/api/auth/get-session?disableCookieCache=true&disableRefresh=true"
function fixture(serve: (request: Request) => Response | Promise<Response>) {
  const paths: string[] = []
  const client = createAuthClient({
    baseURL,
    plugins: [emailOTPClient()],
    fetchOptions: {
      customFetchImpl(input, init) {
        const request = new globalThis.Request(input, init)
        const url = new URL(request.url)
        paths.push(url.pathname + url.search)
        return Promise.resolve(serve(request))
      }
    }
  })
  const layer = emailOtpChangeAddressLayer(client)
  return {
    paths,
    client,
    send: () =>
      Effect.runPromise(
        RequestCurrentAddressOtp.make().effect.pipe(Effect.provide(layer))
      ),
    request: (code: string) =>
      Effect.runPromise(
        RequestNewAddressOtp.make({
          newEmail,
          currentCode: Redacted.make(code)
        }).effect.pipe(Effect.provide(layer))
      ),
    confirm: (code: string) =>
      Effect.runPromise(
        ConfirmNewAddressOtp.make({
          newEmail,
          newCode: Redacted.make(code)
        }).effect.pipe(Effect.provide(layer))
      )
  }
}

test("default settings layer does not install two-address commands", async () => {
  const context = await Effect.runPromise(
    Effect.scoped(Layer.build(accountSettingsLayer()))
  )
  expect(
    Option.isNone(Context.getOption(context, RequestCurrentAddressOtp))
  ).toBe(true)
  expect(Option.isNone(Context.getOption(context, RequestNewAddressOtp))).toBe(
    true
  )
  expect(Option.isNone(Context.getOption(context, ConfirmNewAddressOtp))).toBe(
    true
  )
})

test.each([
  null,
  { user: { ...user, emailVerified: false }, session },
  { user, session: { ...session, userId: "other" } }
])("all phases reject a missing or unverified owner %#", async (current) => {
  const f = fixture(() => Response.json(current))
  expect(await f.send()).toBe("unconfirmed")
  expect(await f.request("123456")).toBe("unconfirmed")
  expect(await f.confirm("012345")).toBe("unconfirmed")
  expect(f.paths).toStrictEqual([read, read, read])
})

test.each([
  null,
  { user, session },
  {
    user: { ...user, email: nextAddress },
    session: { ...session, id: "another" }
  },
  {
    user: { ...user, id: "another", email: nextAddress },
    session: { ...session, userId: "another" }
  },
  { user: { ...user, email: nextAddress, emailVerified: false }, session }
])("acknowledgement is not a confirmed mutation %#", async (after) => {
  let reads = 0
  const f = fixture((request) => {
    if (request.method !== "GET") return Response.json({ success: true })
    reads += 1
    return Response.json(reads === 1 ? { user, session } : after)
  })
  expect(await f.confirm("123456")).toBe("unconfirmed")
  expect(f.paths).toStrictEqual([
    read,
    "/api/auth/email-otp/change-email",
    read
  ])
})

test("commands do not serialize the address or either code", () => {
  for (const command of [
    RequestNewAddressOtp.make({
      newEmail,
      currentCode: Redacted.make("012345")
    }),
    ConfirmNewAddressOtp.make({ newEmail, newCode: Redacted.make("987654") })
  ])
    expect(JSON.stringify(command)).not.toMatch(
      /new@example\.test|012345|987654/u
    )
})

test.each([true, false])(
  "provider consumes purpose-bound proofs; occupied destination=%s",
  async (occupied) => {
    const receiver = new Map<string, string>()
    const auth = betterAuth({
      baseURL,
      secret: crypto.randomUUID() + crypto.randomUUID(),
      database: memoryAdapter({
        user: [],
        session: [],
        account: [],
        verification: []
      }),
      logger: { disabled: true },
      emailAndPassword: { enabled: true },
      plugins: [
        emailOTP({
          changeEmail: { enabled: true, verifyCurrentEmail: true },
          sendVerificationOTP({ type, email, otp }) {
            receiver.set(`${type}:${email}`, otp)
            return Promise.resolve()
          }
        })
      ]
    })
    if (occupied)
      await auth.api.signUpEmail({
        body: {
          name: "Occupied",
          email: nextAddress,
          password: crypto.randomUUID()
        }
      })

    let cookie = ""
    const f = fixture(async (request) => {
      request.headers.set("origin", baseURL)
      if (cookie) request.headers.set("cookie", cookie)
      const response = await auth.handler(request)
      const headers = response.headers.getSetCookie()
      if (headers.length > 0)
        cookie = Array.map(headers, (h) => h.split(";", 1)[0]).join("; ")
      return response
    })
    await f.client.emailOtp.sendVerificationOtp({
      email: currentAddress,
      type: "sign-in"
    })
    const loginCode = receiver.get(`sign-in:${currentAddress}`) ?? ""
    const login = await f.client.signIn.emailOtp({
      email: currentAddress,
      otp: loginCode
    })
    expect(login.error).toBeNull()
    await f.client.emailOtp.sendVerificationOtp({
      email: currentAddress,
      type: "sign-in"
    })
    expect(
      await f.request(receiver.get(`sign-in:${currentAddress}`) ?? "")
    ).toBe("unconfirmed")
    expect(receiver.has(`change-email:${nextAddress}`)).toBe(false)
    expect(await f.send()).toBe("acknowledged")
    expect(
      await f.request(
        receiver.get(`email-verification:${currentAddress}`) ?? ""
      )
    ).toBe("acknowledged")
    expect((await f.client.getSession()).data?.user.email).toBe(currentAddress)
    expect(receiver.has(`change-email:${nextAddress}`)).toBe(!occupied)
    expect(
      await f.confirm(receiver.get(`change-email:${nextAddress}`) ?? "000000")
    ).toBe(occupied ? "unconfirmed" : "changed")
    const expectedAddress = occupied ? currentAddress : nextAddress
    expect((await f.client.getSession()).data?.user.email).toBe(expectedAddress)
  }
)
