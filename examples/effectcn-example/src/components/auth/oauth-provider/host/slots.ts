import {
  createBetterAuthOAuthClientManager,
  type oauthProviderPlugin
} from "@better-auth-ui/core/plugins/oauth-provider"
import {
  AuthSettings,
  SignUpEmailDetailed,
  SignUpWithEmailDetailed
} from "@better-auth-ui/effect-ui"
import { Layer } from "effect"
import { Component } from "effect/ui"
import {
  makeOAuthConsent,
  makeOAuthSelectAccount,
  makeOAuthSignUp,
  type OAuthRequestOptions
} from "../consent/views"
import { makeAuthorizedApplications, makeOAuthClients } from "../management"
import {
  applicationsHost,
  requestProvider,
  type OAuthProviderUiClient
} from "./client"

export type OAuthProviderHost = OAuthRequestOptions["host"] & {
  readonly client: OAuthProviderUiClient
  /** Snapshot from the signed-in host. Dispose mounted slots and bind again when it changes. */
  readonly session: { readonly user: { readonly id: string } } | null
  readonly origin: string
  readonly copy: (value: string) => Promise<void>
}

type Core = ReturnType<typeof oauthProviderPlugin>

export class OAuthProviderSlots {
  readonly core: Core
  constructor(core: Core) {
    this.core = core
  }
  bind(
    settings: AuthSettings["Service"],
    host: OAuthProviderHost,
    messages: Record<string, unknown>
  ) {
    const core = this.core
    const localization = {
      ...core.localization,
      ...Object.fromEntries(
        Object.entries(messages).filter(([, v]) => typeof v === "string")
      )
    }
    const common = {
      localization,
      ...(core.scopeMetadata !== undefined && {
        scopeMetadata: core.scopeMetadata
      })
    }
    const paths = core.viewPaths.auth
    const segments = Object.values(paths)
    if (
      new Set(segments).size !== segments.length ||
      segments.some(
        (s) =>
          !/^[a-zA-Z0-9_-]+$/u.test(s) ||
          [
            "sign-in",
            "sign-up",
            "sign-out",
            "redirect",
            "verify-email",
            "two-factor",
            "forgot-password",
            "reset-password"
          ].includes(s)
      )
    ) {
      throw new Error("Invalid OAuth Provider auth paths")
    }
    const path = core.viewPaths.settings.oauthClients
    if (
      (core.clientManagement || core.organizationClientManager) &&
      (!/^[a-zA-Z0-9_-]+$/u.test(path) ||
        [
          "account",
          "security",
          "organizations",
          "settings",
          "people",
          "roles",
          "teams"
        ].includes(path))
    ) {
      throw new Error("Invalid OAuth Provider management path")
    }
    const provider = requestProvider(host.client)
    function authRoute(url: URL) {
      if (url.origin !== host.origin || url.username || url.password) {
        return undefined
      }
      const options = { ...common, provider, host, oauthQuery: url.search }
      switch (url.pathname) {
        case `/auth/${paths.oauthConsent}`: {
          return {
            view: "oauthConsent" as const,
            component: makeOAuthConsent(options)
          }
        }
        case `/auth/${paths.oauthSelectAccount}`: {
          return {
            view: "oauthSelectAccount" as const,
            component: makeOAuthSelectAccount(options)
          }
        }
        case `/auth/${paths.oauthSignUp}`: {
          const settingsLayer = Layer.succeed(AuthSettings, settings)
          const formLayer = Layer.provideMerge(
            Layer.merge(
              SignUpEmailDetailed.layerWithAdditionalFields,
              SignUpWithEmailDetailed.layerWithAdditionalFields
            ),
            settingsLayer
          )
          return {
            view: "oauthSignUp" as const,
            component: Component.provide(makeOAuthSignUp(options), formLayer)
          }
        }
        default: {
          return undefined
        }
      }
    }
    const manager =
      core.clientManager ?? createBetterAuthOAuthClientManager(host.client)
    const orgManager = core.organizationClientManager
    const management = {
      localization,
      copy: host.copy,
      fieldRequired: settings.localization.auth.fieldRequired,
      copyToClipboard: settings.localization.settings.copyToClipboard,
      copiedToClipboard: settings.localization.settings.copiedToClipboard
    }
    const tab = { label: localization.oauthClients, path }
    const signedIn = Boolean(host.session?.user.id.trim())
    return {
      authRoute,
      securityCards:
        signedIn && core.showConnectedApplications
          ? [
              makeAuthorizedApplications({
                ...applicationsHost(host.client),
                ...common
              })
            ]
          : [],
      settingsTabs:
        signedIn && core.clientManagement
          ? [
              {
                ...tab,
                view: "oauthClients" as const,
                component: makeOAuthClients({
                  ...management,
                  manager,
                  owner: { type: "user" }
                })
              }
            ]
          : [],
      organizationTabs:
        signedIn && orgManager
          ? [
              {
                ...tab,
                id: "oauthClients" as const,
                component: ({
                  organizationId,
                  organizationSlug
                }: {
                  readonly organizationId: string
                  readonly organizationSlug: string
                }) => {
                  if (!organizationId.trim() || !organizationSlug.trim())
                    throw new Error("Missing route organization")
                  return makeOAuthClients({
                    ...management,
                    manager: orgManager,
                    owner: {
                      type: "organization",
                      organizationId,
                      organizationSlug
                    }
                  })
                }
              }
            ]
          : []
    }
  }
}
