import { createAuthClient } from "better-auth/client"
import { Effect } from "effect"
import { expect, it } from "vitest"
import {
  AuthSettings,
  billingPlugin,
  dashPlugin,
  ssoPlugin,
  type BillingAdapter,
  type AuthLayerOptions
} from "../src"

const resolve = (plugins: NonNullable<AuthLayerOptions["plugins"]>) =>
  Effect.runPromise(
    AuthSettings.pipe(
      Effect.provide(
        AuthSettings.layer({
          authClient: createAuthClient({ baseURL: "http://localhost:3100" }),
          plugins
        })
      )
    )
  )

it("resolves SSO discovery and provider settings only in the configured root", async () => {
  const { plugins } = await resolve([
    ssoPlugin({ emailFirst: false, path: "identity" })
  ])
  expect(plugins).toMatchObject([
    { id: "sso", emailFirst: false, organization: true, path: "identity" }
  ])
  expect((await resolve([])).plugins).toStrictEqual([])
})

it("uses Dash's bounded page size without opting into IP disclosure", async () => {
  const { plugins } = await resolve([
    dashPlugin({ pageSize: 101, admin: false })
  ])
  expect(plugins).toMatchObject([
    {
      id: "dash",
      pageSize: 100,
      showIpAddress: false,
      admin: false,
      viewPaths: { settings: { activity: "activity" } }
    }
  ])
})

const unused = () =>
  Promise.reject(new Error("configuration must not contact the provider"))

it("retains the personal billing adapter and rejects unsupported organization scope", async () => {
  const adapter: BillingAdapter = {
    id: "local",
    supports: { cancel: false, restore: false, seats: false },
    scopes: { user: true, organization: false },
    listPlans: unused,
    getState: unused,
    checkout: unused,
    openPortal: unused,
    cancel: unused,
    restore: unused,
    updateSeats: unused
  }
  const { plugins } = await resolve([billingPlugin({ adapter })])
  expect(plugins).toMatchObject([
    { id: "billing", user: true, organization: false, adapter }
  ])
  expect(() => billingPlugin({ adapter, organization: true })).toThrow(
    "local does not support explicit organization billing."
  )
})
