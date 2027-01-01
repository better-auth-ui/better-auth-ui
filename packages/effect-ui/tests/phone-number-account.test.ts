import { createAuthClient } from "better-auth/client"
import { phoneNumberClient } from "better-auth/client/plugins"
import { Effect, Redacted, Schema } from "effect"
import { expect, test } from "vitest"
import {
  AccountPhoneState,
  ReadAccountPhone,
  SendAccountPhoneOtp,
  VerifyAccountPhone,
  RemoveAccountPhone,
  phoneNumberAccountLayer
} from "../src"

const phone = "+12025550123"
const replacement = "+12025550124"
const otp = "012345"
const user = {
  id: "fixture-owner",
  phoneNumber: phone,
  phoneNumberVerified: true
}
const session = {
  id: "fixture-session",
  token: "fixture-token",
  userId: user.id
}
const before = { user, session }
const after = { session, user: { ...user, phoneNumber: replacement } }
const empty = {
  session,
  user: { ...user, phoneNumber: null, phoneNumberVerified: false }
}
const verified = { status: true, user: after.user, token: session.token }
const fresh =
  "/api/auth/get-session?disableCookieCache=true&disableRefresh=true"
function fixture(...responses: unknown[]) {
  const calls: unknown[] = []
  const client = createAuthClient({
    baseURL: "https://fixture.example.test",
    plugins: [phoneNumberClient()],
    fetchOptions: {
      customFetchImpl(input, init) {
        const url = new URL(input instanceof Request ? input.url : input)
        calls.push([
          url.pathname + url.search,
          typeof init?.body === "string" ? JSON.parse(init.body) : null
        ])
        return Promise.resolve(Response.json(responses.shift()))
      }
    }
  })
  const layer = phoneNumberAccountLayer(client)
  const owner = { ownerId: Redacted.make(user.id) }
  const number = { ...owner, phoneNumber: Redacted.make(replacement) }
  const run = <A>(command: {
    effect: Effect.Effect<
      A,
      never,
      | ReadAccountPhone
      | SendAccountPhoneOtp
      | VerifyAccountPhone
      | RemoveAccountPhone
    >
  }) => {
    for (const value of [user.id, replacement, otp])
      expect(JSON.stringify(command)).not.toContain(value)
    return Effect.runPromise(command.effect.pipe(Effect.provide(layer)))
  }
  return {
    calls,
    read: () => run(ReadAccountPhone.make({})),
    send: () => run(SendAccountPhoneOtp.make(number)),
    verify: () =>
      run(VerifyAccountPhone.make({ ...number, code: Redacted.make(otp) })),
    remove: () => run(RemoveAccountPhone.make(owner))
  }
}
test("projects only the verified account phone and owner, both redacted", async () => {
  const result = await fixture(before).read()
  expect(result).toMatchObject({ _tag: "Ready" })
  if (!Schema.is(AccountPhoneState.members[0])(result) || !result.phoneNumber)
    throw new Error("missing phone")
  expect(Redacted.value(result.phoneNumber)).toBe(phone)
  expect(Redacted.value(result.ownerId)).toBe(user.id)
  for (const sensitive of [phone, user.id, session.token])
    expect(JSON.stringify(result)).not.toContain(sensitive)
  expect(await fixture(empty).read()).toMatchObject({
    _tag: "Ready",
    phoneNumber: null
  })
})
test.each([
  null,
  { ...before, user: { ...user, id: "other" } },
  { ...before, session: { ...session, token: "" } },
  { ...empty, user: { ...empty.user, phoneNumberVerified: true } }
])("guards every mutation before contacting provider", async (current) => {
  for (const action of ["send", "verify", "remove"] as const) {
    const f = fixture(current)
    expect(await f[action]()).toBe(
      current === null ? "signed-out" : "unavailable"
    )
    expect(f.calls).toStrictEqual([[fresh, null]])
  }
})
test("targets only replacement and confirms changes on the original session", async () => {
  const f = fixture(
    empty,
    { message: "code sent" },
    empty,
    verified,
    after,
    after,
    { status: true },
    empty
  )
  expect(await f.send()).toBe("acknowledged")
  expect(await f.verify()).toBe("updated")
  expect(await f.remove()).toBe("removed")
  expect(f.calls).toStrictEqual([
    [fresh, null],
    ["/api/auth/phone-number/send-otp", { phoneNumber: replacement }],
    [fresh, null],
    [
      "/api/auth/phone-number/verify",
      {
        phoneNumber: replacement,
        code: otp,
        updatePhoneNumber: true,
        disableSession: true
      }
    ],
    [fresh, null],
    [fresh, null],
    ["/api/auth/update-user", { phoneNumber: null }],
    [fresh, null]
  ])
})
test("rejects contradictory acknowledgements, identity swaps and unconfirmed changes", async () => {
  expect(
    await fixture(before, { message: "code sent", status: false }).send()
  ).toBe("unavailable")
  for (const reply of [
    { ...verified, token: "new" },
    { ...verified, user },
    { ...verified, status: false },
    { ...verified, user: { ...after.user, id: "other" } }
  ])
    expect(await fixture(before, reply, after).verify()).toBe("unavailable")
  for (const current of [
    before,
    null,
    { ...after, session: { ...session, id: "new" } }
  ])
    expect(await fixture(before, verified, current).verify()).toBe(
      "unavailable"
    )
  for (const current of [
    before,
    { ...empty, user: { ...empty.user, phoneNumberVerified: true } }
  ])
    expect(await fixture(before, { status: true }, current).remove()).toBe(
      "unavailable"
    )
  expect(
    await fixture(before, { status: true, error: "failure" }, empty).remove()
  ).toBe("unavailable")
  const switched = {
    user: { ...user, id: "other" },
    session: { ...session, userId: "other" }
  }
  expect(await fixture(switched, verified, after).verify()).toBe("unavailable")
})
