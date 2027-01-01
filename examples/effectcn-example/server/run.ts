import { Array } from "effect"
import { readFile } from "node:fs/promises"
import { fixtureContinuationMeta } from "../src/auth-redirect.ts"
import { invitationSignInHref } from "../src/invitation-auth-route.ts"
import { baseAuthViewPaths } from "../src/organization-route-config.ts"
import { passwordRecoveryOtpPath } from "../src/password-recovery-otp-route.ts"
import { isPublicNavigationPath } from "../src/public-navigation-meta.ts"
import { verifyEmailLinkPath } from "../src/verify-email-link-route.ts"
import {
  decorateNavigationDocument,
  hostname,
  startExample,
  type StartExampleOptions
} from "./example.ts"

import { createLocalMagicLink } from "./local-magic-link.ts"
import type { CaptureAccountEmailChangeOtp } from "./fixture-account-settings.ts"
import type { OrganizationCapacityPolicy } from "./organization-capacity-policy.ts"
import type { OrganizationCreationPolicy } from "./organization-creation-policy.ts"

type SiteOptions = {
  readonly deviceAuthorization?: StartExampleOptions["deviceAuthorization"]
  readonly anonymousOptions?: StartExampleOptions["anonymousOptions"]
  readonly lastLoginMethodConsent?: boolean
  readonly usernameOptions?: StartExampleOptions["usernameOptions"]
  readonly webAuthnLocalhost?: true
  readonly twoFactorViewPath?: string
  readonly receiveDeleteVerification?: StartExampleOptions["receiveDeleteVerification"]
  readonly twoFactorOptions?: StartExampleOptions["twoFactorOptions"]
  readonly enableOrganizationSettings?: true
  readonly organizationBillingCode?: NonNullable<
    StartExampleOptions["organizationBillingCode"]
  >
  readonly enableOrganizationTeams?: true
  readonly enableOrganizationTeamAdministration?: true
  readonly maximumTeams?: number
  readonly maximumMembersPerTeam?: number
  readonly enableOrganizationDynamicRoles?: true
  readonly disableOrganizationDeletion?: boolean
  readonly organizationOptions?: StartExampleOptions["organizationOptions"]
  readonly organizationMemberPageSize?: number
  readonly organizationCreationPolicy?: OrganizationCreationPolicy
  readonly organizationCapacityPolicy?: OrganizationCapacityPolicy
  readonly exposeOrganizationInvitationRoles?: true
  readonly organizationAllowMultipleRoles?: true
  readonly viteCacheDir?: string
  readonly captureAccountEmailChangeOtp?: CaptureAccountEmailChangeOtp
  readonly captureVerificationOtp?: NonNullable<
    StartExampleOptions["captureVerificationOtp"]
  >
  readonly port: number
  readonly dev: boolean
  readonly inspect: boolean
  readonly database: "fixture" | "neon"
}

export function startExampleSite(
  options: SiteOptions
): ReturnType<typeof startSite>
export function startExampleSite(
  port: number,
  dev: boolean,
  inspect: boolean,
  database: SiteOptions["database"]
): ReturnType<typeof startSite>
export function startExampleSite(
  ...args:
    | [options: SiteOptions]
    | [
        port: number,
        dev: boolean,
        inspect: boolean,
        database: SiteOptions["database"]
      ]
) {
  const options =
    args.length === 1
      ? args[0]
      : { port: args[0], dev: args[1], inspect: args[2], database: args[3] }
  return startSite(options)
}

async function startSite({
  port,
  dev,
  inspect,
  database,
  anonymousOptions,
  lastLoginMethodConsent,
  deviceAuthorization,
  usernameOptions,
  webAuthnLocalhost,
  receiveDeleteVerification,
  twoFactorOptions,
  twoFactorViewPath,
  enableOrganizationSettings,
  organizationBillingCode,
  enableOrganizationTeams,
  enableOrganizationTeamAdministration,
  maximumTeams,
  maximumMembersPerTeam,
  enableOrganizationDynamicRoles,
  disableOrganizationDeletion,
  organizationOptions,
  organizationMemberPageSize,
  organizationCreationPolicy,
  organizationCapacityPolicy,
  exposeOrganizationInvitationRoles,
  organizationAllowMultipleRoles,
  viteCacheDir,
  captureAccountEmailChangeOtp,
  captureVerificationOtp
}: SiteOptions) {
  if (webAuthnLocalhost && database !== "fixture")
    throw new Error("WebAuthn localhost requires the fixture.")
  const browserOrigin = `http://${webAuthnLocalhost ? "localhost" : hostname}:${globalThis.String(port)}`
  let transformSettingsIndex:
    | ((path: string, html: string) => Promise<string>)
    | undefined
  const renderSettingsDocument = async (path: string) => {
    if (!dev) {
      return readFile(
        new globalThis.URL("../dist/index.html", import.meta.url),
        "utf8"
      )
    }
    if (!transformSettingsIndex) {
      throw new Error("Account document renderer is not ready")
    }

    const html = await readFile(
      new globalThis.URL("../index.html", import.meta.url),
      "utf8"
    )
    return transformSettingsIndex(path, html)
  }

  let deliveryOrigin = browserOrigin
  const mailbox =
    database === "fixture"
      ? createLocalMagicLink(() => deliveryOrigin)
      : undefined
  const localMagicLink = mailbox && { takeLink: mailbox.takeLink }
  const backend = await startExample({
    ...(mailbox && { siteMagicLinkDelivery: mailbox.receive }),
    ...(deviceAuthorization && { deviceAuthorization }),
    port: dev ? 0 : port,
    database,
    ...(anonymousOptions !== undefined && { anonymousOptions }),
    ...(usernameOptions !== undefined && { usernameOptions }),
    ...(twoFactorViewPath !== undefined && { twoFactorViewPath }),
    ...(organizationBillingCode !== undefined && { organizationBillingCode }),
    ...(enableOrganizationTeams === true && { enableOrganizationTeams }),
    ...(enableOrganizationTeamAdministration === true && {
      enableOrganizationTeamAdministration
    }),
    ...(maximumTeams !== undefined && { maximumTeams }),
    ...(maximumMembersPerTeam !== undefined && { maximumMembersPerTeam }),
    ...(enableOrganizationDynamicRoles === true && {
      enableOrganizationDynamicRoles
    }),
    ...(database === "fixture" && {
      ...(lastLoginMethodConsent !== undefined && { lastLoginMethodConsent }),
      fixtureHomeProfile: true,
      enableAccountSettings: true,
      ...(captureAccountEmailChangeOtp && { captureAccountEmailChangeOtp }),
      ...(captureVerificationOtp && { captureVerificationOtp }),
      enableSecuritySettings: true,
      ...(receiveDeleteVerification && { receiveDeleteVerification }),
      ...(twoFactorOptions && { twoFactorOptions }),
      ...(dev && {
        renderAuthDocument: () => renderSettingsDocument("/auth/sign-in")
      }),
      renderAccountDocument: () => renderSettingsDocument("/settings/account"),
      renderAdminUsersDocument: () => renderSettingsDocument("/admin/users"),
      renderSecurityDocument: () =>
        renderSettingsDocument("/settings/security"),
      renderTwoFactorDocument: renderSettingsDocument
    }),
    ...(enableOrganizationSettings && {
      enableOrganizationSettings,
      ...(disableOrganizationDeletion !== undefined && {
        disableOrganizationDeletion
      }),
      ...(organizationOptions && { organizationOptions }),
      ...(organizationMemberPageSize !== undefined && {
        organizationMemberPageSize
      }),
      ...(organizationCreationPolicy && { organizationCreationPolicy }),
      ...(organizationCapacityPolicy !== undefined && {
        organizationCapacityPolicy
      }),
      ...(exposeOrganizationInvitationRoles && {
        exposeOrganizationInvitationRoles
      }),
      ...(organizationAllowMultipleRoles && {
        organizationAllowMultipleRoles
      }),
      renderOrganizationDocument: renderSettingsDocument
    }),
    ...(database === "neon" && {
      renderLauncherDocument: renderSettingsDocument
    }),
    publicOrigin: browserOrigin
  })

  if (dev) {
    try {
      const { createServer } = await import("vite")
      const { acceptInvitationHref } = backend
      const invitationSignInPattern =
        acceptInvitationHref === undefined
          ? undefined
          : invitationSignInHref(
              `${acceptInvitationHref}?invitationId=`
            ).replace("?", String.raw`\?`)
      const baseAuthSegments = Object.values(baseAuthViewPaths).join("|")
      const frontend = await createServer({
        ...(viteCacheDir ? { cacheDir: viteCacheDir } : {}),
        mode: inspect ? "inspect" : "development",
        plugins: [
          {
            name: "effect-ui-direct-fixture-pages",
            configureServer(server) {
              // Do not let the SPA fallback serve private direct-fixture pages.
              server.middlewares.use((request, response, next) => {
                const path = request.url?.split("?", 1)[0]
                if (
                  path !== verifyEmailLinkPath &&
                  path !== `${verifyEmailLinkPath}/` &&
                  path !== passwordRecoveryOtpPath &&
                  path !== `${passwordRecoveryOtpPath}/`
                ) {
                  next()
                  return
                }
                response
                  .writeHead(404, {
                    "Cache-Control": "no-store",
                    "Referrer-Policy": "no-referrer"
                  })
                  .end()
              })
            }
          },
          database === "fixture" && {
            name: "effect-ui-fixture-continuation",
            configureServer(server) {
              server.middlewares.use((request, response, next) => {
                const path = request.url
                if (
                  request.method !== "GET" ||
                  !path ||
                  !isPublicNavigationPath(path)
                ) {
                  next()
                  return
                }
                const headers = new Headers()
                if (request.headers.cookie)
                  headers.set("Cookie", request.headers.cookie)
                void (async () => {
                  try {
                    const state = await backend.fixtureNavigationDocument(
                      path,
                      headers
                    )
                    if (
                      !state ||
                      (!state.publicNavigation &&
                        !state.profile &&
                        !state.organizationOptions)
                    ) {
                      next()
                      return
                    }
                    const index = await readFile(
                      new globalThis.URL("../index.html", import.meta.url),
                      "utf8"
                    )
                    const html = await server.transformIndexHtml(path, index)
                    response.writeHead(200, {
                      "Content-Type": "text/html; charset=utf-8",
                      "Cache-Control": "no-store"
                    })
                    response.end(decorateNavigationDocument(html, state))
                  } catch (error) {
                    next(error)
                  }
                })()
              })
            },
            transformIndexHtml: (html) => ({
              html: decorateNavigationDocument(html, {
                magicDocument: backend.magicDocument,
                deviceAuthorization,
                twoFactorViewPath,
                anonymousOptions,
                usernameOptions
              }),
              tags: [
                {
                  tag: "meta",
                  attrs: fixtureContinuationMeta,
                  injectTo: "head"
                },
                ...(lastLoginMethodConsent !== undefined
                  ? [
                      {
                        tag: "meta",
                        attrs: {
                          name: "fixture-last-login-method",
                          content: "enabled"
                        }
                      }
                    ]
                  : [])
              ]
            })
          }
        ],
        server: {
          host: hostname,
          port,
          strictPort: true,
          proxy: {
            "^/api/auth(?:/|$)": backend.origin,
            "^/admin/users(?:[/?]|$)": backend.origin,
            "^/settings/account(?:\\?|$)": backend.origin,
            ...Object.fromEntries(
              backend.organizationRouteRoots.map((root) => [
                `^${root}(?:[/?]|$)`,
                backend.origin
              ])
            ),
            "^/settings/security/?(?:\\?|$)": backend.origin,
            "^/auth/two-factor/?(?:\\?|$)": backend.origin,
            ...(invitationSignInPattern === undefined
              ? {}
              : {
                  [`^${invitationSignInPattern}[\\w-]{1,128}$`]: backend.origin
                }),
            // Dispatch the plugin-owned route and reject unknown auth paths at the backend.
            [`^/auth(?:\\?|$|/(?!(?:${baseAuthSegments})(?:\\?|$)))`]:
              backend.origin,
            // Keep the Vite SPA fallback from serving fixture-only routes.
            ...(database === "fixture"
              ? {}
              : {
                  "^/(?:auth(?:/|$)|(?:\\?|$))": backend.origin
                })
          }
        }
      })
      transformSettingsIndex = (path, html) =>
        frontend.transformIndexHtml(path, html)
      await frontend.listen()
      return {
        origin: browserOrigin,
        localMagicLink,
        confirmDeleteVerification: backend.confirmDeleteVerification,
        organizationDynamicRoleFixture: backend.organizationDynamicRoleFixture,
        organizationTeamFixture: backend.organizationTeamFixture,
        close: async () => {
          try {
            await frontend.close()
          } finally {
            await backend.close()
          }
        }
      }
    } catch (error) {
      await backend.close()
      throw error
    }
  } else {
    deliveryOrigin = webAuthnLocalhost
      ? backend.origin.replace(hostname, "localhost")
      : backend.origin
    return { ...backend, origin: deliveryOrigin, localMagicLink }
  }
}

if (import.meta.main) {
  const dev = Array.contains(process.argv, "--dev")
  const database = process.env["AUTH_DATABASE"] ?? "fixture"
  if (database !== "fixture" && database !== "neon") {
    throw new Error("AUTH_DATABASE must be fixture or neon.")
  }
  if (
    Array.contains(process.argv, "--inspect") &&
    (!dev || database !== "fixture")
  ) {
    throw new Error(
      "The inspector requires local development with the disposable fixture."
    )
  }

  const inspect =
    dev &&
    database === "fixture" &&
    !Array.contains(process.argv, "--no-inspect")
  const portFlag = process.argv.indexOf("--port")
  const rawPort = portFlag === -1 ? "3100" : process.argv[portFlag + 1]
  const port = Number(rawPort)
  if (!rawPort || !/^\d+$/u.test(rawPort) || port < 1 || port > 65_535) {
    throw new Error("--port requires a TCP port from 1 to 65535.")
  }
  const site = await startExampleSite({
    port,
    dev,
    inspect,
    database,
    ...(Array.contains(process.argv, "--device-authorization") && {
      deviceAuthorization: {}
    }),
    ...(Array.contains(process.argv, "--organizations") && {
      enableOrganizationSettings: true as const
    }),
    ...(Array.contains(process.argv, "--webauthn-localhost") && {
      webAuthnLocalhost: true as const
    })
  })
  process.stdout.write(`${site.origin}/auth/sign-in\n`)
}
