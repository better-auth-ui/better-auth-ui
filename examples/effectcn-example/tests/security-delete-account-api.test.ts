import { randomUUID } from "node:crypto"
import { DatabaseSync } from "node:sqlite"
import { betterAuth } from "better-auth"
import { getMigrations } from "better-auth/db/migration"
import { expect, test } from "vitest"
import {
  createFixtureDeleteAccount,
  deleteAccountPath
} from "../server/security-delete-account.ts"

const origin = "http://localhost:4100"
const listenerOrigin = "http://127.0.0.1:4101"

const ownerHeaders = (Cookie: string) => new Headers({ Cookie })

async function fixture(receiveVerification?: (url: string) => void) {
  const database = new DatabaseSync(":memory:")
  try {
    const disposable = new Set<string>()
    const deletion = createFixtureDeleteAccount({
      origin,
      requestOrigin: listenerOrigin,
      database,
      ...(receiveVerification && { receiveVerification }),
      isDisposableOwner: (owner) => disposable.has(owner)
    })
    const options = {
      baseURL: origin,
      secret: randomUUID(),
      database,
      logger: { disabled: true },
      plugins: [deletion.personalApiKeys] satisfies [
        typeof deletion.personalApiKeys
      ],
      emailAndPassword: { enabled: true },
      session: { freshAge: 60, cookieCache: { enabled: false } },
      user: { deleteUser: deletion.deleteUser }
    }
    const { runMigrations } = await getMigrations(options)
    await runMigrations()
    const auth = betterAuth(options)
    const { api, $context } = auth
    const { internalAdapter } = await $context
    const session = (cookie: string) =>
      api.getSession({
        headers: ownerHeaders(cookie),
        query: { disableCookieCache: true, disableRefresh: true }
      })
    const createUser = async (eligible = true) => {
      const email = `${randomUUID()}@synthetic.invalid`
      const password = randomUUID()
      const login = async () =>
        api.signInEmail({
          body: { email, password },
          returnHeaders: true
        })
      const user = await api.signUpEmail({
        body: { email, password, name: "Disposable fixture" }
      })
      if (eligible) disposable.add(user.user.id)
      const newCookie = async () => {
        const { headers } = await login()
        return headers
          .getSetCookie()
          .map((item) => item.split(";", 1)[0])
          .join("; ")
      }
      return {
        password,
        issueKey: async () => {
          await api.createApiKey({
            body: {
              userId: user.user.id,
              configId: "default",
              name: "Disposable key"
            }
          })
        },
        listedKeys: async () =>
          (
            await api.listApiKeys({
              headers: ownerHeaders(await newCookie()),
              query: { configId: "default" }
            })
          ).apiKeys.map(({ name }) => name),
        keyCount: () =>
          Number(
            database
              .prepare(
                'SELECT count(*) AS total FROM "apikey" WHERE "referenceId" = ? AND "configId" = \'default\''
              )
              .get(user.user.id)?.["total"]
          ),
        cookie: await newCookie(),
        newCookie,
        matchMissingLogin: async () => {
          try {
            await login()
            return false
          } catch {
            return true
          }
        },
        removeCredential: () => internalAdapter.deleteAccounts(user.user.id)
      }
    }
    const request = ({
      cookie,
      body,
      target = deleteAccountPath,
      requestOrigin = origin,
      listener = listenerOrigin
    }: {
      cookie?: string
      body?: object
      target?: string
      requestOrigin?: string
      listener?: string
    } = {}) => {
      const headers = new Headers()
      if (cookie) headers.set("Cookie", cookie)
      if (body) {
        headers.set("Origin", requestOrigin)
        headers.set("Content-Type", "application/json")
      }
      const req = new Request(
        `${listener}${target}`,
        body
          ? { method: "POST", headers, body: JSON.stringify(body) }
          : { headers }
      )
      return deletion.handle(req, { target, auth })
    }
    return {
      createUser,
      session,
      request,
      follow: (cookie: string, link: string) =>
        deletion.confirmVerification(
          new Request(`${listenerOrigin}${deleteAccountPath}`, {
            method: "POST",
            headers: {
              Cookie: cookie,
              Origin: origin,
              "Content-Type": "application/json"
            },
            body: "{}"
          }),
          { target: deleteAccountPath, auth },
          link
        ),
      installCleanup: deletion.installCleanup,
      rawDeleteBlocked: async (cookie: string, password: string) => {
        try {
          await api.deleteUser({
            headers: ownerHeaders(cookie),
            body: { password }
          })
          return false
        } catch {
          return true
        }
      },
      close: () => {
        database.close()
      }
    }
  } catch (cause) {
    database.close()
    throw cause
  }
}

async function verify(
  response: Response,
  status: number,
  expected: object,
  clearCookie = false
) {
  expect(response.status).toBe(status)
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  const cookies = response.headers.getSetCookie()
  expect(cookies.length > 0).toBe(clearCookie)
  expect(cookies.every((value) => /\bMax-Age=0\b/iu.test(value))).toBe(true)
  expect(response.headers.has("Location")).toBe(false)
  // Compare only memberships; never print a response that unexpectedly exposes private data.
  const body = (await response.json()) as object
  const keys = Object.keys(expected)
  expect(Object.is(Object.keys(body).length, keys.length)).toBe(true)
  expect(
    keys.every((key) => Reflect.get(body, key) === Reflect.get(expected, key))
  ).toBe(true)
}

const denied = { confirmed: false }

test.each([true, false])(
  "verification preserves the account until the matching session follows the link (credential: %s)",
  async (credential) => {
    let link = ""
    const site = await fixture((url) => {
      link = url
    })
    try {
      site.installCleanup()
      const owner = await site.createUser()
      const other = await site.createUser()
      await owner.issueKey()
      if (!credential) await owner.removeCredential()
      const cookie = owner.cookie
      await verify(await site.request({ cookie }), 200, {
        needsPassword: false,
        verification: true
      })
      await verify(
        await site.request({ cookie, body: { password: owner.password } }),
        400,
        denied
      )
      expect(Boolean(link)).toBe(false)
      await verify(await site.request({ cookie, body: {} }), 200, {
        confirmed: false,
        verificationSent: true
      })
      expect(Boolean(link)).toBe(true)
      await verify(
        await site.follow(cookie, link.replace(origin, listenerOrigin)),
        400,
        denied
      )
      await verify(await site.follow(other.cookie, link), 400, denied)
      expect(Boolean(await site.session(cookie))).toBe(true)
      expect(owner.keyCount()).toBe(1)
      await verify(
        await site.follow(cookie, link),
        200,
        { confirmed: true },
        true
      )
      expect(Boolean(await site.session(cookie))).toBe(false)
      expect(owner.keyCount()).toBe(0)
      expect(Boolean(await site.session(other.cookie))).toBe(true)
      await verify(await site.follow(cookie, link), 401, denied)
    } finally {
      site.close()
    }
  }
)

test("only freshly provisioned fixture owners can reach the confirmed deletion path", async () => {
  const site = await fixture()
  try {
    const owner = await site.createUser()
    const other = await site.createUser(false)
    const secondCookie = await owner.newCookie()
    await owner.issueKey()
    await other.issueKey()
    const deleteOwner = (body: object) =>
      site.request({ cookie: owner.cookie, body })
    const unchanged = async () => {
      expect(owner.keyCount()).toBe(1)
      expect(other.keyCount()).toBe(1)
      for (const cookie of [owner.cookie, secondCookie, other.cookie]) {
        expect(Boolean(await site.session(cookie))).toBe(true)
      }
    }
    await verify(await deleteOwner({ password: owner.password }), 503, denied)
    await unchanged()
    site.installCleanup()
    await verify(await site.request(), 401, denied)
    await verify(await site.request({ body: {} }), 401, denied)
    await unchanged()
    await verify(await site.request({ cookie: owner.cookie }), 200, {
      needsPassword: true
    })
    await verify(
      await site.request({
        cookie: owner.cookie,
        body: {},
        requestOrigin: "http://127.0.0.1:4101"
      }),
      403,
      denied
    )
    await verify(
      await site.request({
        cookie: owner.cookie,
        body: { password: owner.password },
        listener: "http://localhost:4101"
      }),
      403,
      denied
    )
    await verify(
      await site.request({
        cookie: owner.cookie,
        body: {},
        target: `${deleteAccountPath}?unexpected=1`
      }),
      404,
      denied
    )
    await verify(
      await site.request({
        cookie: other.cookie,
        body: { password: other.password }
      }),
      403,
      denied
    )
    expect(await site.rawDeleteBlocked(owner.cookie, owner.password)).toBe(true)
    await unchanged()
    for (const body of [
      {},
      { password: "" },
      { password: randomUUID() },
      { password: owner.password, owner: "unused" },
      { password: owner.password, token: "unused" }
    ]) {
      await verify(await deleteOwner(body), 400, denied)
      await unchanged()
    }
    expect(await owner.listedKeys()).toStrictEqual(["Disposable key"])
    await verify(
      await deleteOwner({ password: owner.password }),
      200,
      { confirmed: true },
      true
    )
    expect(owner.keyCount()).toBe(0)
    expect(other.keyCount()).toBe(1)
    expect(Boolean(await site.session(owner.cookie))).toBe(false)
    expect(Boolean(await site.session(secondCookie))).toBe(false)
    expect(await owner.matchMissingLogin()).toBe(true)
    expect(Boolean(await site.session(other.cookie))).toBe(true)
    await verify(await deleteOwner({ password: owner.password }), 401, denied)
    expect(await other.listedKeys()).toStrictEqual(["Disposable key"])
  } finally {
    site.close()
  }
})

test("credentialless owner needs a fresh session, never a fabricated email receipt", async () => {
  const site = await fixture()
  try {
    const owner = await site.createUser()
    const freshCookie = await owner.newCookie()
    site.installCleanup()
    await owner.issueKey()
    await owner.removeCredential()
    await verify(await site.request({ cookie: owner.cookie }), 200, {
      needsPassword: false
    })
    const realNow = Date.now
    try {
      Date.now = () => realNow() + 65_000
      await verify(
        await site.request({ cookie: owner.cookie, body: {} }),
        403,
        {
          ...denied,
          reason: "reauthentication-required"
        }
      )
      expect(Boolean(await site.session(owner.cookie))).toBe(true)
      expect(owner.keyCount()).toBe(1)
    } finally {
      Date.now = realNow
    }
    await verify(
      await site.request({ cookie: freshCookie, body: {} }),
      200,
      { confirmed: true },
      true
    )
    expect(Boolean(await site.session(owner.cookie))).toBe(false)
    expect(Boolean(await site.session(freshCookie))).toBe(false)
    expect(owner.keyCount()).toBe(0)
  } finally {
    site.close()
  }
})
