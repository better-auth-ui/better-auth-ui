import { SecureRandom } from "effect/crypto"
import { expect, test } from "vitest"
import { startExample } from "../server/example.ts"
import { fixtureTwoFactorPath } from "../server/security-two-factor.ts"

const cookies = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((value) => value.split(";", 1)[0])
    .join("; ")

test("OTP enrollment leads to a provider-issued sign-in challenge", async () => {
  const email = "delivered@example.test"
  let code = ""
  const fixture = await startExample({
    port: 0,
    database: "fixture",
    enableSecuritySettings: true,
    twoFactorOptions: {
      receiveSignInOtp: (delivery) => {
        if (delivery.email === email) code = delivery.code
        return Promise.resolve()
      }
    }
  })
  try {
    const password = Buffer.from(SecureRandom.randomBytesUnsafe(24)).toString(
      "hex"
    )
    const post = (path: string, body: object, cookie = "") =>
      fetch(`${fixture.origin}${path}`, {
        method: "POST",
        headers: {
          Origin: fixture.origin,
          Cookie: cookie,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(body)
      })
    const signup = await post("/api/auth/sign-up/email", {
      name: "Delivered",
      username: "delivered",
      email,
      password
    })
    expect(signup.status).toBe(200)
    const activated = await post(
      `${fixtureTwoFactorPath}/enable`,
      { password, method: "otp" },
      cookies(signup)
    )
    expect(activated.status).toBe(200)
    expect(await activated.json()).toStrictEqual({ enabled: true })
    const signin = await post("/api/auth/sign-in/email", { email, password })
    expect(signin.status).toBe(200)
    expect(await signin.json()).toStrictEqual({
      twoFactorRedirect: true,
      twoFactorMethods: ["otp"]
    })
    const challenge = cookies(signin)
    const sendPath = "/api/auth/two-factor/send-otp"
    expect((await post(sendPath, {}, cookies(activated))).status).toBe(409)
    const sent = await post(sendPath, {}, challenge)
    expect(sent.status).toBe(200)
    expect(await sent.json()).toStrictEqual({ status: true })
    expect(/^\d{6}$/u.test(code)).toBe(true)
    const verified = await post(
      "/api/auth/two-factor/verify-otp",
      { code },
      challenge
    )
    expect(verified.status).toBe(200)
    const status = await fetch(
      `${fixture.origin}${fixtureTwoFactorPath}/status`,
      { headers: { Cookie: cookies(verified) } }
    )
    expect(await status.json()).toStrictEqual({
      enabled: true,
      deliveredCodeEnrollment: true
    })
  } finally {
    await fixture.close()
  }
})
