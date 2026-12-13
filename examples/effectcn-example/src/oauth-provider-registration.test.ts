import { AuthSettings } from "@better-auth-ui/effect-ui"
import type { OAuthClientManager } from "@better-auth-ui/core/plugins/oauth-provider"
import { Effect } from "effect"
import { chromium } from "playwright"
import { createAuthClient } from "better-auth/client"
import { oauthProviderClient } from "@better-auth/oauth-provider/client"
import { multiSessionClient } from "better-auth/client/plugins"
import { build } from "vite"
import { expect, it, vi } from "vitest"
import {
  bindOAuthProvider,
  createOAuthProviderUiClient,
  oauthProviderPlugin
} from "./components/auth/oauth-provider-plugin"

const client = createOAuthProviderUiClient({
  baseURL: "http://localhost:3000",
  fetchOptions: {
    customFetchImpl: () => Promise.reject(new Error("Unexpected request"))
  }
})
const host = {
  client,
  origin: "http://localhost:3000",
  allowedRedirectOrigins: [],
  session: { user: { id: "local-user" } },
  navigate: vi.fn<(url: string) => void>(),
  copy: vi.fn<(text: string) => Promise<void>>()
}
function bind(
  plugin?: ReturnType<typeof oauthProviderPlugin>,
  session: typeof host.session | null = host.session
) {
  return Effect.runSync(
    Effect.map(AuthSettings, (settings) =>
      bindOAuthProvider(settings, { ...host, session })
    ).pipe(
      Effect.provide(
        AuthSettings.layer({
          authClient: client,
          plugins: plugin ? [plugin] : []
        })
      )
    )
  )
}
it("only binds installed slots, preserves ordinary sign-up, and defers provider operations until mount", () => {
  expect(bind()).toBeUndefined()
  const ui = bind(oauthProviderPlugin())
  if (!ui) throw new Error("Missing registration")
  expect(ui.securityCards).toHaveLength(1)
  expect(ui.settingsTabs).toHaveLength(0)
  expect(ui.organizationTabs).toHaveLength(0)
  const resolve = (path: string) =>
    ui.authRoute(new URL(path, host.origin))?.view
  expect(resolve("/auth/sign-up")).toBeUndefined()
  expect(
    resolve("https://elsewhere.invalid/auth/oauth-consent")
  ).toBeUndefined()
  expect(resolve("/auth/oauth-consent?client_id=local")).toBe("oauthConsent")
  expect(resolve("/auth/oauth-sign-up")).toBe("oauthSignUp")
  expect(resolve("/auth/select-account")).toBe("oauthSelectAccount")
  const guest = bind(oauthProviderPlugin({ clientManagement: true }), null)
  expect(guest?.securityCards).toStrictEqual([])
  expect(guest?.settingsTabs).toStrictEqual([])
  expect(
    guest?.authRoute(new URL("/auth/oauth-sign-up", host.origin))?.view
  ).toBe("oauthSignUp")
  expect(host.navigate).not.toHaveBeenCalled()
})
it("refuses clients whose default redirect handler could bypass the view guard", () => {
  const automatic = createAuthClient({
    plugins: [oauthProviderClient(), multiSessionClient()]
  })
  const settings = AuthSettings.layer({
    authClient: automatic,
    plugins: [oauthProviderPlugin()]
  })
  expect(() =>
    Effect.runSync(
      Effect.map(AuthSettings, (s) =>
        bindOAuthProvider(s, { ...host, client: automatic })
      ).pipe(Effect.provide(settings))
    )
  ).toThrow("OAuth Provider requires the registered redirect-safe UI client")
})

it("uses configured routes and localized labels and enables management independently", () => {
  const manager = {
    list: vi.fn<OAuthClientManager["list"]>(),
    create: vi.fn<OAuthClientManager["create"]>(),
    delete: vi.fn<OAuthClientManager["delete"]>(),
    rotateSecret: vi.fn<OAuthClientManager["rotateSecret"]>(),
    update: vi.fn<OAuthClientManager["update"]>()
  }
  const ui = bind(
    oauthProviderPlugin({
      path: "approve",
      showConnectedApplications: false,
      clientManagement: true,
      organizationClientManager: manager,
      clientManagementPath: "developers",
      localization: { oauthClients: "Local developers" }
    })
  )
  if (!ui) throw new Error("Missing registration")
  expect(ui.securityCards).toStrictEqual([])
  expect(
    ui.authRoute(new URL("/auth/oauth-consent", host.origin))
  ).toBeUndefined()
  expect(ui.authRoute(new URL("/auth/approve", host.origin))?.view).toBe(
    "oauthConsent"
  )
  expect(ui.settingsTabs).toMatchObject([
    { view: "oauthClients", path: "developers", label: "Local developers" }
  ])
  expect(ui.organizationTabs).toMatchObject([
    { id: "oauthClients", path: "developers", label: "Local developers" }
  ])
  expect(
    ui.organizationTabs[0]?.component({
      organizationId: "north-id",
      organizationSlug: "north"
    })
  ).toBeDefined()
  expect(() =>
    ui.organizationTabs[0]?.component({
      organizationId: "",
      organizationSlug: "north"
    })
  ).toThrow("Missing route organization")
  expect(manager.list).not.toHaveBeenCalled()
  expect(() => bind(oauthProviderPlugin({ signUpPath: "sign-up" }))).toThrow(
    "Invalid OAuth Provider auth paths"
  )
})

it("mounts with the registered session, scoped route owner and verified provider results", async () => {
  const fixture = `
 import {bindOAuthProvider,createOAuthProviderUiClient,oauthProviderPlugin} from './components/auth/oauth-provider-plugin'
 import {AuthSettings} from '@better-auth-ui/effect-ui';import {Effect} from 'effect';import {BrowserHost} from 'effect/ui/html'
 const client=createOAuthProviderUiClient({baseURL:location.origin}), calls=window.calls=[];
 const plugin=oauthProviderPlugin({organizationClientManager:{list:async owner=>{calls.push(owner);return []}},clientManagement:true,localization:{authorizationRequest:'Local authorization'}})
 Effect.runFork(Effect.scoped(Effect.gen(function*(){
 const ui=bindOAuthProvider(yield* AuthSettings,{client,session:(yield* Effect.promise(()=>client.getSession())).data,origin:location.origin,allowedRedirectOrigins:[location.origin],navigate:url=>calls.push(url),copy:async()=>{}})
 yield* BrowserHost.mountEffect(ui.authRoute(new URL(location.href)).component,{},document.querySelector('main'))
 yield* BrowserHost.mountEffect(ui.organizationTabs[0].component({organizationId:'route-id',organizationSlug:'route-slug'}),{},document.querySelector('aside'))
 yield* BrowserHost.mountEffect(ui.settingsTabs[0].component,{},document.querySelector('section'))
 yield* Effect.never}).pipe(Effect.provide(AuthSettings.layer({authClient:client,plugins:[plugin]})))))`
  const bundle = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: "silent",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "local-consumer",
        enforce: "pre",
        load: (id) => (id === import.meta.filename ? fixture : null)
      }
    ],
    build: {
      write: false,
      lib: { entry: import.meta.filename, formats: ["es"] }
    }
  })
  if (!Array.isArray(bundle) || !bundle[0]?.output[0])
    throw new Error("Missing fixture")
  const browser = await chromium.launch({
    executablePath: process.env["CHROMIUM_PATH"] ?? "/usr/bin/chromium"
  })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(4000)
    const origin = "http://localhost:3000",
      query = "?client_id=local&sig=synthetic",
      requests: { path: string; body: unknown }[] = []
    await page.route("**/*", async (route) => {
      const req = route.request()
      const path = new URL(req.url()).pathname
      if (path === "/auth/oauth-consent") {
        await route.fulfill({
          contentType: "text/html",
          body: "<main></main><aside></aside><section></section>"
        })
        return
      }
      requests.push({ path, body: req.postDataJSON() })
      const responses: Record<string, unknown> = {
        "/api/auth/get-session": {
          session: { id: "local-session" },
          user: {
            id: "user",
            name: "Local account",
            email: "local@example.invalid"
          }
        },
        "/api/auth/oauth2/public-client-prelogin": {
          client_name: "Local application"
        },
        "/api/auth/oauth2/consent": {
          redirect: true,
          url: "https://outside.invalid/callback"
        },
        "/api/auth/oauth2/get-clients": []
      }
      if (!(path in responses)) {
        await route.abort()
        return
      }
      await route.fulfill({ json: responses[path] })
    })
    await page.goto(`${origin}/auth/oauth-consent${query}`)
    await page.addScriptTag({
      type: "module",
      content: bundle[0].output[0].code
    })
    await page.getByText("Local application", { exact: true }).first().waitFor()
    await page.getByRole("button", { name: "Authorize", exact: true }).click()
    await expect
      .poll(() => requests)
      .toContainEqual({
        path: "/api/auth/oauth2/consent",
        body: { accept: true, oauth_query: query }
      })
    await expect
      .poll(() => requests)
      .toContainEqual({
        path: "/api/auth/oauth2/public-client-prelogin",
        body: { client_id: "local", oauth_query: query }
      })
    await expect
      .poll(() =>
        page
          .getByRole("button", { name: "Authorize", exact: true })
          .isDisabled()
      )
      .toBe(true)
    expect(await page.evaluate("window.calls")).toStrictEqual([
      {
        type: "organization",
        organizationId: "route-id",
        organizationSlug: "route-slug"
      }
    ])
    expect(
      requests.some((r) => r.path === "/api/auth/oauth2/get-clients")
    ).toBe(true)
    expect(page.url()).toBe(`${origin}/auth/oauth-consent${query}`)
  } finally {
    await browser.close()
  }
}, 30_000)
