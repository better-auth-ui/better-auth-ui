import { Schema } from "effect"
import { request } from "playwright"
import { expect, it, onTestFinished } from "vitest"
import { fixture, startExample } from "../server/example"
import { seededPhoneNumber } from "../server/fixture-phone-number"

const isPhoneSession = Schema.is(
  Schema.Struct({
    user: Schema.Struct({
      id: Schema.String,
      phoneNumber: Schema.NullOr(Schema.String),
      phoneNumberVerified: Schema.NullOr(Schema.Boolean)
    })
  })
)

async function setup(changePhoneNumber: boolean) {
  let code = ""
  const app = await startExample({
    port: 0,
    database: "fixture",
    renderAccountDocument: () => Promise.resolve('<main id="app"></main>'),
    phoneNumberOptions: {
      changePhoneNumber,
      capture: (delivery) => {
        code = delivery.code
      }
    }
  })
  onTestFinished(app.close)
  return async () => {
    const api = await request.newContext({
      baseURL: app.origin,
      extraHTTPHeaders: { Origin: app.origin }
    })
    onTestFinished(() => api.dispose())
    const post = async (path: string, data: object) =>
      (await api.post(`/api/auth/${path}`, { data })).status()
    return {
      post,
      marker: async () => {
        const doc = await api.get("/settings/account")
        expect(doc.status()).toBe(200)
        return JSON.parse(
          /data-phone-number-plugin='([^']+)'/u.exec(await doc.text())?.[1] ??
            "null"
        ) as unknown
      },
      signup: (name: string) =>
        post("sign-up/email", {
          email: `${name}@example.test`,
          username: name,
          name,
          password: fixture.password
        }),
      send: (phoneNumber: string) =>
        post("phone-number/send-otp", { phoneNumber }),
      verify: (phoneNumber: string, otp = code) =>
        post("phone-number/verify", {
          phoneNumber,
          code: otp,
          updatePhoneNumber: true,
          disableSession: true
        }),
      remove: () => post("update-user", { phoneNumber: null }),
      current: async () => {
        const session: unknown = await (
          await api.get(
            "/api/auth/get-session?disableCookieCache=true&disableRefresh=true"
          )
        ).json()
        if (!isPhoneSession(session))
          throw new Error("Expected a phone session")
        const { id, phoneNumber, phoneNumberVerified } = session.user
        return { id, phoneNumber, phoneNumberVerified }
      }
    }
  }
}

const first = "+12025550101"
const second = "+12025550102"

it("persists verified changes only on the disposable session's own account", async () => {
  const connect = await setup(true)
  const owner = await connect()
  const login = {
    email: "mobileowner@example.test",
    password: fixture.password
  }
  expect(await owner.signup("mobileowner")).toBe(200)
  expect(await owner.marker()).toStrictEqual({
    signIn: true,
    path: "phone-number",
    changePhoneNumber: true
  })
  const { id } = await owner.current()
  expect(typeof id).toBe("string")
  expect(await owner.send(first)).toBe(200)
  expect(await owner.verify(first)).toBe(200)
  expect(await owner.current()).toStrictEqual({
    id,
    phoneNumber: first,
    phoneNumberVerified: true
  })
  expect(await owner.send(second)).toBe(200)
  expect(await owner.verify(second, "invalid")).toBe(400)
  expect(await owner.verify("invalid")).toBe(400)
  expect(await owner.verify(seededPhoneNumber)).toBe(400)
  expect(await owner.current()).toStrictEqual({
    id,
    phoneNumber: first,
    phoneNumberVerified: true
  })
  expect(await owner.verify(second)).toBe(200)
  expect(await owner.post("sign-out", {})).toBe(200)
  expect(await owner.remove()).toBe(403)
  expect(await owner.verify(first)).toBe(403)
  const other = await connect()
  expect(await other.signup("mobileother")).toBe(200)
  expect(await other.send(second)).toBe(200)
  expect(await other.verify(second)).toBe(400)
  expect(
    await other.post("update-user", { phoneNumber: null, userId: id })
  ).toBe(400)
  expect(await other.remove()).toBe(200)
  const fresh = await connect()
  expect(await fresh.post("sign-in/email", login)).toBe(200)
  expect(await fresh.current()).toStrictEqual({
    id,
    phoneNumber: second,
    phoneNumberVerified: true
  })
  expect(await fresh.remove()).toBe(200)
  expect(await fresh.post("sign-out", {})).toBe(200)
  expect(await fresh.post("sign-in/email", login)).toBe(200)
  expect(await fresh.current()).toStrictEqual({
    id,
    phoneNumber: null,
    phoneNumberVerified: false
  })
})

it("never admits arbitrary profile updates or seeded-account mutations", async () => {
  const connect = await setup(true)
  const api = await connect()
  expect(await api.post("sign-in/email", fixture)).toBe(200)
  expect(await api.remove()).toBe(403)
  expect(await api.verify(first)).toBe(403)
  expect(await api.post("update-user", { name: "Changed" })).toBe(400)
  expect(await api.post("update-user", { phoneNumber: first })).toBe(400)
  expect(await api.post("update-user?extra", { phoneNumber: null })).toBe(404)
})

it("keeps phone management opt-in", async () => {
  const connect = await setup(false)
  const api = await connect()
  expect(await api.signup("mobileowner")).toBe(200)
  expect(await api.marker()).toStrictEqual({
    signIn: true,
    path: "phone-number",
    changePhoneNumber: false
  })
  expect(await api.verify(first)).toBe(400)
  expect(await api.remove()).toBe(404)
})
