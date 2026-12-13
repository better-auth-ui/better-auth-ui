import { mountDefaultAdminUsers } from "./mount-admin-users"
import { fixtureApiKeyPlugin } from "./organization-api-key-host"
import { OneTapChallengeContinuation } from "./components/auth/one-tap"
import { mountEmailOtpFlows, createSignInFlow } from "./mount-email-otp-flows"
import { forgotOtpHref } from "./email-otp-flow-layers"
import { emailCodeEntryFor, mountMagicLink } from "./mount-magic-link"
import { mountEmailOtp } from "./mount-email-otp"
import { isEmailOtpPage } from "./email-otp-root"
import { mountPhoneRecovery } from "./mount-phone-recovery"
import { mountPhoneNumber } from "./mount-phone-number"
import { isPhoneNumberSignInPage } from "./phone-number-root"
import {
  continueTwoFactorSignIn,
  mountTwoFactorContinuation,
  twoFactorContinuationPath
} from "./two-factor-continuation"

import {
  type AuthLayerOptions,
  AuthSettings,
  readOrganizationPresentation,
  requestPasswordResetOtpLayer,
  resetPasswordOtpLayer,
  sendVerificationEmailLayer,
  sendVerificationOtpLayer,
  sessionStatusLayer,
  signInEmailLayer,
  signInUsernameLayer,
  signOutLayer,
  SignUpEmailDetailed,
  SignUpEmail,
  SignUpWithEmailDetailed,
  SignUpWithEmail,
  verifyEmailOtpLayer
} from "@better-auth-ui/effect-ui"
import { BrowserHost } from "effect/ui/html"
import { createAuthClient } from "better-auth/client"
import {
  emailOTPClient,
  deviceAuthorizationClient
} from "better-auth/client/plugins"
import {
  deviceHref,
  deviceReturn
} from "./components/auth/device-authorization-plugin"
import {
  makeDeviceAuthorization,
  DeviceEvent
} from "./components/auth/device-authorization/device-authorization"
import { Effect, Fiber, Layer, Match, Option, Redacted, Schema } from "effect"
import { TwoFactorChallenge } from "./components/auth/security-two-factor-challenge/two-factor-challenge"
import {
  authRedirectPath,
  fixtureContinuationMeta,
  redirectAfterSession,
  redirectAfterSignIn
} from "./auth-redirect"
import {
  AcceptInvitation,
  AcceptInvitationEvent
} from "./components/auth/organization/accept-invitation"
import { AuthRedirect } from "./components/auth/auth-redirect"
import { PasswordRecoveryOtp } from "./components/auth/password-recovery-otp"
import { ChallengeSignInEvent } from "./components/auth/sign-in-with-username"
import { SignOut } from "./components/auth/sign-out"
import {
  signupOfferForRoot,
  openManualVerification
} from "./signup-email-otp-offer"
import {
  GuestSignUpEvent,
  OfferSignUpEvent
} from "./components/auth/sign-up/definition"
import { guestRegistration } from "./components/auth/sign-up"
import { VerifyEmailLink } from "./components/auth/verify-email-link"
import { VerifyEmailOtp } from "./components/auth/verify-email-otp"
import { UserIdentity } from "./components/user/user-avatar"
import { UserView } from "./components/user/user-view"
import { mountAccountSettings } from "./mount-account-settings"

import {
  organizationCommandsLive,
  organizationPlugin,
  OrganizationViewPathsSchema
} from "./components/auth/organization/organization-plugin"
import { organizationModelFieldsField } from "./components/auth/organization/commands"
import { organizationLogoSettingsField } from "./components/auth/organization/profile-definition"
import {
  fixtureLogoDelete,
  fixtureLogoResize,
  fixtureLogoUpload
} from "./organization-logo-resize-fixture"
import {
  mountOrganizationContext,
  mountPersonalSwitcher,
  mountOrganizations
} from "./mount-organizations"
import {
  exampleAuthRoot,
  createExampleClient,
  type ExampleAuthRoot
} from "./two-factor-root"
import { mountSecuritySettings } from "./mount-security-settings"
import {
  baseAuthViewPaths,
  OrganizationDynamicAccessControlSchema,
  resolveOrganizationRoutes
} from "./organization-route-config"
import { readInvitationAuthRoute } from "./invitation-auth-route"
import {
  invitationRoleLabelsFixtureAttribute,
  invitationRoleLabelsFixtureOptions,
  loadLocalizedOrganizationRecipientSettings,
  localizedOrganizationRecipientAttribute
} from "./organization-recipient-settings"
import {
  publicSignInPath as signInPath,
  publicSignUpPath
} from "./public-navigation-meta"
import { createExampleThemes, mountUserMenus } from "./example-user-menu"
import { hasPublicNavigation, mountPublicNavigation } from "./public-router"
import {
  hasPasswordRecoveryOtpMarker,
  isCleanPage,
  passwordRecoveryOtpPath
} from "./password-recovery-otp-route"
import {
  readMaybeVerifyEmailLinkStatus,
  verifyEmailLinkPath
} from "./verify-email-link-route"
import {
  launcherChallengeSource,
  launcherDestination,
  launcherLink,
  launcherSessionRedirect
} from "./launcher-auth"
import { mountLauncherResult } from "./launcher-result"
import "./components/auth/sign-in.css"

const accountPath = "/settings/account"

function readAccountProfile(root: HTMLElement) {
  const profile = root.dataset["accountProfile"]
  if (!profile) {
    return Option.none()
  }

  delete root.dataset["accountProfile"]
  try {
    const input: unknown = JSON.parse(decodeURIComponent(profile))
    return Schema.decodeUnknownOption(UserIdentity)(input)
  } catch {
    return Option.none()
  }
}

const OrganizationRouteOptionsSchema = Schema.Struct({
  checkSlug: Schema.optionalKey(Schema.Boolean),
  dynamicAccessControl: Schema.optionalKey(
    OrganizationDynamicAccessControlSchema
  ),
  hideSlug: Schema.optionalKey(Schema.Boolean),
  ...organizationLogoSettingsField,
  ...organizationModelFieldsField,
  slugPrefix: Schema.optionalKey(Schema.String),
  viewPaths: Schema.optionalKey(OrganizationViewPathsSchema),
  rolesEnabled: Schema.optionalKey(Schema.Literal(true)),
  teamsEnabled: Schema.optionalKey(Schema.Literal(true))
})

function readOrganizationRouteOptions(root: HTMLElement) {
  const encoded = root.dataset["organizationOptions"]
  if (encoded === undefined) return {}
  return Schema.decodeUnknownSync(OrganizationRouteOptionsSchema)(
    JSON.parse(decodeURIComponent(encoded))
  )
}

function organizationPageLayer(
  plugin: ReturnType<typeof organizationPlugin>,
  localizedRecipient = false,
  apiKeysEnabled = false
) {
  const withSettings = (
    configuredPlugin: typeof plugin,
    locale?: AuthLayerOptions["locale"]
  ) => {
    const settings = AuthSettings.layer({
      authClient: createAuthClient(),
      plugins: [
        configuredPlugin,
        ...(apiKeysEnabled ? [fixtureApiKeyPlugin] : [])
      ],
      ...(locale === undefined ? {} : { locale })
    })
    return organizationCommandsLive.pipe(Layer.provideMerge(settings))
  }
  return localizedRecipient
    ? Layer.unwrap(
        Effect.promise(async () => {
          const { locale, pluginOptions } =
            await loadLocalizedOrganizationRecipientSettings()
          return withSettings(
            organizationPlugin({ ...plugin, ...pluginOptions }),
            locale
          )
        })
      )
    : withSettings(plugin)
}

function start() {
  const root = document.querySelector<HTMLElement>("#app")
  if (!root) {
    throw new Error("Missing application root")
  }

  const launcher = root.dataset["exampleLauncher"] === "true"
  const url = new URL(window.location.href)
  const githubEnabled = launcher && root.dataset["github"] === "true"
  if (githubEnabled) {
    const startGitHub = async (event: MouseEvent) => {
      const button =
        event.target instanceof Element &&
        event.target.closest('button[data-example-github="true"]')
      if (!(button instanceof HTMLButtonElement) || button.disabled) return
      button.disabled = true
      try {
        const { error } = await createAuthClient().signIn.social({
          provider: "github",
          callbackURL: launcherDestination(url)
        })
        if (error) window.location.assign("/auth/error")
      } catch {
        window.location.assign("/auth/error")
      } finally {
        button.disabled = false
      }
    }
    root.addEventListener("click", (event) => {
      void startGitHub(event)
    })
  }
  const client = createExampleClient(root.ownerDocument, launcher)
  const themes = createExampleThemes()
  const authRoot = exampleAuthRoot(
    root,
    client,
    themes,
    launcher
      ? {
          socialProviders: githubEnabled ? ["github"] : [],
          redirectTo: launcherDestination(url)
        }
      : undefined
  )
  if (
    authRoot.magicLink?.fallback &&
    [
      publicSignUpPath,
      "/auth/forgot-password",
      "/auth/reset-password"
    ].includes(url.pathname)
  ) {
    window.location.replace(signInPath)
    return
  }
  const { name, content } = fixtureContinuationMeta
  const fixtureEnabled = globalThis.Boolean(
    document.head.querySelector(`meta[name="${name}"][content="${content}"]`)
  )

  const home = url.pathname === "/"
  const account = url.pathname === accountPath
  const security = url.pathname === "/settings/security"
  const organizationSettings = root.dataset["organizationSettings"] === "true"
  const localizedRecipient = root.hasAttribute(
    localizedOrganizationRecipientAttribute
  )
  const {
    dynamicAccessControl,
    rolesEnabled: legacyRolesEnabled,
    ...routeOptions
  } = readOrganizationRouteOptions(root)
  const useFixtureLogoCallbacks =
    fixtureEnabled && url.searchParams.get("fixture-logo-callbacks") === "demo"
  const useFixtureLogoResize =
    useFixtureLogoCallbacks ||
    (fixtureEnabled && url.searchParams.get("fixture-logo-resize") === "demo")
  const logoExtension = routeOptions.logo?.extension ?? "png"
  const fixtureLogo = {
    ...routeOptions.logo,
    ...(
      {
        png: { extension: "png" },
        webp: { extension: "webp" },
        jpg: { extension: "jpg" },
        inherit: { extension: "inherit" }
      } as const
    )[logoExtension],
    resize: fixtureLogoResize,
    ...(useFixtureLogoCallbacks && {
      upload: fixtureLogoUpload,
      delete: fixtureLogoDelete
    })
  }
  const organization = organizationPlugin({
    ...routeOptions,
    ...(organizationSettings &&
      (dynamicAccessControl !== undefined || legacyRolesEnabled === true) && {
        dynamicAccessControl: dynamicAccessControl ?? { permissions: {} }
      }),
    ...(useFixtureLogoResize && { logo: fixtureLogo }),
    ...(root.hasAttribute(invitationRoleLabelsFixtureAttribute) &&
      invitationRoleLabelsFixtureOptions)
  })
  const teamsEnabled =
    organizationSettings && routeOptions.teamsEnabled === true
  const organizationRoutes = resolveOrganizationRoutes({
    ...organization,
    ...(teamsEnabled && { teamsEnabled: true })
  })
  const organizationPage = organizationRoutes.read(url.pathname)
  const acceptInvitationHref = organizationSettings
    ? organizationRoutes.acceptInvitationHref
    : undefined
  const invitationId =
    root.dataset["organizationInvitation"] === "true" &&
    acceptInvitationHref !== undefined
      ? readInvitationAuthRoute(url, acceptInvitationHref)
      : undefined
  const organizationsHref = organizationSettings
    ? organizationRoutes.organizationsHref
    : undefined
  const maybeUser =
    home || account || security || organizationPage
      ? readAccountProfile(root)
      : Option.none()
  const routed =
    (launcher || fixtureEnabled) &&
    Option.isNone(maybeUser) &&
    hasPublicNavigation(document.head, url)

  if (launcher && url.pathname.startsWith("/auth/")) {
    root.className = "my-auto flex justify-center p-4 md:p-6"
  }

  if (home && !routed) {
    root.className = "flex grow items-center justify-center px-4"
  }

  const headerAccount = document.querySelector<HTMLElement>("#account-menu")
  const user = Option.getOrUndefined(maybeUser)
  const personalIdentity = user && {
    name:
      user.displayUsername ||
      user.username ||
      user.name ||
      user.email ||
      "Account",
    ...(user.image && { image: user.image })
  }
  if (
    personalIdentity &&
    organizationSettings &&
    (account || security || home)
  ) {
    mountPersonalSwitcher({
      root,
      headerAccount,
      personalIdentity,
      layer: organizationPageLayer(organization, localizedRecipient)
    })
  }
  mountUserMenus({
    themes,
    binding: authRoot.themeBinding,
    multiSession: authRoot.multiSession,
    user: Option.getOrUndefined(maybeUser),
    header: headerAccount,
    center: home && !routed ? root : null,
    fixtureEnabled
  })

  if (
    url.pathname === "/admin/users" &&
    root.dataset["adminUsers"] === "true"
  ) {
    document.title = "Users · EffectCN Example"
    root.className = "mx-auto w-full max-w-6xl p-4 md:p-6"
    mountDefaultAdminUsers(root)
    return
  }

  const device = fixtureEnabled && authRoot.deviceAuthorization
  if (device && url.pathname === deviceHref(device)) {
    document.title = device.localization.deviceAuthorization
    root.className = "flex grow items-center justify-center px-4"
    const DeviceAuthorization = makeDeviceAuthorization(
      device,
      createAuthClient({ plugins: [deviceAuthorizationClient()] }),
      url.searchParams
    )
    BrowserHost.mount(DeviceAuthorization, {}, root, {
      head: false,
      onEmit: DeviceEvent.match({
        RequestedSignIn: ({ code }) => {
          window.location.replace(
            `${signInPath}?view=document#device=${Redacted.value(code)}`
          )
        },
        RequestedReturn: () => {
          window.location.replace("/")
        }
      })
    }).pipe(Layer.launch, Effect.runFork)
    return
  }
  if (root.dataset["twoFactorChallenge"] === "true") {
    if (
      Option.isNone(authRoot.plugin) ||
      url.pathname !== twoFactorContinuationPath(authRoot.plugin.value)
    ) {
      window.location.replace(signInPath)
      return
    }
    mountTwoFactorContinuation(root, {
      plugin: authRoot.plugin.value,
      emailEnabled: root.dataset["twoFactorEmail"] === "true",
      acceptInvitationHref
    })
  } else if (invitationId !== undefined) {
    document.title = "Organization Invitation · EffectCN Example"
    root.className = "mx-auto w-full max-w-3xl grow p-4 md:p-6"
    const returnToInbox = () => {
      window.location.replace(organizationRoutes.organizationsHref)
    }
    Layer.effectDiscard(
      Effect.gen(function* () {
        const settings = yield* AuthSettings
        const props = {
          invitationId,
          ...readOrganizationPresentation(settings)
        }

        const view = yield* BrowserHost.mountEffect(
          AcceptInvitation,
          props,
          root,
          {
            head: false,
            onEmit: AcceptInvitationEvent.match({
              Accepted: returnToInbox,
              Rejected: returnToInbox,
              Returned: returnToInbox
            })
          }
        )
        // Display the viewer only after mounting. This read never authorizes a decision.
        const session = yield* Effect.tryPromise((signal) =>
          createAuthClient().getSession({
            query: { disableRefresh: true, disableCookieCache: true },
            fetchOptions: { signal }
          })
        ).pipe(Effect.option)
        if (Option.isSome(session) && session.value.data) {
          const { name: viewerName, email } = session.value.data.user
          view.setProps({ ...props, viewer: { name: viewerName, email } })
        }
      })
    ).pipe(
      Layer.provide(organizationPageLayer(organization, localizedRecipient)),
      Layer.launch,
      Effect.runFork
    )
  } else if (routed) {
    mountPublicNavigation(root, themes, authRoot, client)
  } else if (organizationPage?.page === "organizations") {
    if (Option.isSome(maybeUser) && organizationSettings) {
      document.title = "Organizations · EffectCN Example"
      root.className = "mx-auto w-full max-w-3xl grow p-4 md:p-6"
      mountOrganizations({
        root,
        headerAccount,
        ...(personalIdentity && { personalIdentity }),
        layer: organizationPageLayer(organization, localizedRecipient)
      })
    }
  } else if (organizationPage) {
    if (Option.isSome(maybeUser))
      mountOrganizationContext({
        root,
        headerAccount,
        page: organizationPage.page,
        teamsEnabled,
        layer: organizationPageLayer(
          {
            ...organization,
            slug: organizationPage.slug
          },
          false,
          root.dataset["apiKeyPlugin"] === "true"
        )
      })
  } else if (security) {
    document.title = "Security · EffectCN Example"
    if (
      Option.isSome(maybeUser) &&
      root.dataset["securitySettings"] === "true"
    ) {
      root.className = "mx-auto w-full max-w-3xl grow p-4 md:p-6"
      mountSecuritySettings(
        root,
        authRoot.plugin,
        organizationsHref,
        authRoot.settings
      )
    }
  } else if (account) {
    document.title = "Account · EffectCN Example"
    const profile = root.querySelector<HTMLElement>("#account-user")

    if (
      Option.isSome(maybeUser) &&
      root.dataset["accountSettings"] === "true"
    ) {
      root.className = "mx-auto w-full max-w-3xl grow p-4 md:p-6"
      mountAccountSettings({
        authRoot,
        root,
        themes,
        ...(organizationsHref === undefined ? {} : { organizationsHref })
      })
    } else if (Option.isSome(maybeUser) && profile) {
      BrowserHost.mount(UserView, { user: maybeUser.value }, profile, {
        head: false
      }).pipe(Layer.launch, Effect.runFork)
    }
  } else if (!home) {
    mountAuthPage(
      root,
      { url, fixtureEnabled, launcher, acceptInvitationHref },
      authRoot,
      client
    )
  }
}

function mountAuthPage(
  root: HTMLElement,
  {
    url,
    fixtureEnabled,
    launcher,
    acceptInvitationHref
  }: {
    readonly launcher: boolean
    readonly url: URL
    readonly fixtureEnabled: boolean
    readonly acceptInvitationHref: string | undefined
  },
  authRoot: ExampleAuthRoot,
  client: ReturnType<typeof createExampleClient>
) {
  if (
    launcher &&
    (url.pathname === "/auth/callback" || url.pathname === "/auth/error")
  ) {
    mountLauncherResult(root, url)
    return
  }
  const enabled = launcher || fixtureEnabled
  const destination = launcher
    ? launcherDestination(url)
    : redirectAfterSignIn(url, fixtureEnabled, acceptInvitationHref)
  const challengeSource = launcher
    ? launcherChallengeSource(url, acceptInvitationHref)
    : url
  const entryUrl = launcher ? new URL(url.pathname, url.origin) : url
  if (
    enabled &&
    mountMagicLink(root, authRoot, entryUrl, launcher ? url : undefined)
  )
    return
  if (
    enabled &&
    mountEmailOtpFlows(root, authRoot, entryUrl, launcher ? url : undefined)
  )
    return
  if (fixtureEnabled && mountPhoneRecovery(root, authRoot, url)) return
  const recoveryEnabled = hasPasswordRecoveryOtpMarker(document.head)

  if (
    isEmailOtpPage(entryUrl, authRoot.emailOtp?.signInHref) ||
    (url.pathname === signInPath &&
      authRoot.emailOtp?.fallback &&
      !authRoot.phoneNumber?.fallback)
  ) {
    mountEmailOtp(root, authRoot, () => {
      window.location.assign(destination)
    })
    return
  }
  if (
    isPhoneNumberSignInPage(url, authRoot.phoneNumber?.signInHref) ||
    (url.pathname === signInPath && authRoot.phoneNumber?.fallback)
  ) {
    mountPhoneNumber(root, authRoot, () => {
      window.location.assign(
        redirectAfterSignIn(url, fixtureEnabled, acceptInvitationHref)
      )
    })
  } else if (url.pathname === passwordRecoveryOtpPath) {
    if (!recoveryEnabled || !isCleanPage(url, passwordRecoveryOtpPath)) {
      return
    }

    document.title = "Password Recovery · EffectCN Example"
    root.className = "grid min-h-svh place-items-center px-4"
    const recovery = createAuthClient({ plugins: [emailOTPClient()] })
    const app = BrowserHost.mount(
      PasswordRecoveryOtp,
      { signInHref: signInPath },
      root,
      {
        onEmit: () => {
          window.location.replace(signInPath)
        }
      }
    ).pipe(
      Layer.provide(
        Layer.merge(
          requestPasswordResetOtpLayer(recovery),
          resetPasswordOtpLayer(recovery)
        )
      )
    )
    app.pipe(Layer.launch, Effect.runFork)
  } else if (url.pathname === verifyEmailLinkPath) {
    const maybeStatus = readMaybeVerifyEmailLinkStatus(document.head)
    if (Option.isNone(maybeStatus) || url.search || url.hash) {
      return
    }

    document.title = "Verify Email · EffectCN Example"
    root.className = "grid min-h-svh place-items-center px-4"
    const app = BrowserHost.mount(
      VerifyEmailLink,
      { status: maybeStatus.value },
      root
    ).pipe(Layer.provide(sendVerificationEmailLayer(client)))
    app.pipe(Layer.launch, Effect.runFork)
  } else if (url.pathname === authRedirectPath) {
    document.title = "Auth Redirect · EffectCN Example"
    root.className = "grid min-h-svh place-items-center"
    const app = BrowserHost.mount(AuthRedirect, {}, root, {
      onEmit: ({ _tag }) => {
        window.location.replace(
          launcher
            ? launcherSessionRedirect(url, _tag)
            : redirectAfterSession(url, _tag)
        )
      }
    }).pipe(Layer.provide(sessionStatusLayer(client)))
    app.pipe(Layer.launch, Effect.runFork)
  } else if (url.pathname === `/auth/${baseAuthViewPaths.signOut}`) {
    document.title = "Sign Out · EffectCN Example"

    const button = document.createElement("button")
    button.type = "button"
    button.textContent = "Sign Out"
    button.className =
      "rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground"
    button.addEventListener(
      "click",
      () => {
        root.replaceChildren()
        const app = BrowserHost.mount(SignOut, {}, root, {
          onEmit: () => {
            window.location.replace(signInPath)
          }
        }).pipe(Layer.provide(signOutLayer(client)))
        app.pipe(Layer.launch, Effect.runFork)
      },
      { once: true }
    )

    root.replaceChildren(button)
  } else if (url.pathname === `/auth/${baseAuthViewPaths.verifyEmail}`) {
    if (!fixtureEnabled) {
      return
    }

    document.title = "Verify Email · EffectCN Example"
    root.className = "grid min-h-svh place-items-center px-4"
    const verification = createAuthClient({ plugins: [emailOTPClient()] })
    const app = BrowserHost.mount(VerifyEmailOtp, {}, root, {
      onEmit: () => {
        window.location.replace("/settings/account")
      }
    }).pipe(
      Layer.provide(
        Layer.merge(
          sendVerificationOtpLayer(verification),
          verifyEmailOtpLayer(verification)
        )
      )
    )
    app.pipe(Layer.launch, Effect.runFork)
  } else if (url.pathname === publicSignUpPath) {
    if (!enabled) {
      return
    }

    document.title = "Sign Up · EffectCN Example"
    if (!launcher) root.className = "grid min-h-svh place-items-center px-4"
    const registrationLayer = Layer.mergeAll(
      authRoot.guestLayer,
      Layer.succeed(OneTapChallengeContinuation, (methods) => {
        continueTwoFactorSignIn(
          root,
          authRoot,
          methods,
          challengeSource,
          enabled,
          acceptInvitationHref
        )
      }),
      SignUpEmail.layerWithAdditionalFields,
      SignUpEmailDetailed.layerWithAdditionalFields,
      SignUpWithEmail.layerWithAdditionalFields,
      SignUpWithEmailDetailed.layerWithAdditionalFields
    ).pipe(Layer.provideMerge(authRoot.settings))
    const app = Effect.gen(function* () {
      const props = {
        signInHref: launcher ? launcherLink(url, signInPath) : signInPath,
        exampleLayout: true,
        ...(launcher && { githubEnabled: root.dataset["github"] === "true" }),
        emailCodeEntry: emailCodeEntryFor(
          yield* AuthSettings,
          launcher ? url : undefined
        ),
        magicEntry:
          launcher && authRoot.magicLink
            ? {
                ...authRoot.magicLink,
                href: launcherLink(url, authRoot.magicLink.href)
              }
            : authRoot.magicLink
      }
      const options = {
        onEmit: (event: typeof GuestSignUpEvent.Type) => {
          window.location.assign(
            !GuestSignUpEvent.is("Accepted")(event) ? destination : accountPath
          )
        }
      }
      const offer = signupOfferForRoot(yield* AuthSettings, root)
      if (offer)
        return yield* BrowserHost.mount(offer.document, props, root, {
          onEmit: OfferSignUpEvent.match({
            SignedIn: options.onEmit,
            ManualVerificationOffered: openManualVerification,
            Accepted: options.onEmit,
            GuestSignedIn: options.onEmit
          })
        }).pipe(Layer.launch)
      if (authRoot.usernameOptions) {
        const registration = yield* guestRegistration.signUpFromSettings
        return yield* Match.value(registration).pipe(
          Match.discriminatorsExhaustive("mode")({
            legacy: ({ component }) =>
              BrowserHost.mount(component, props, root, options),
            detailed: ({ component }) =>
              BrowserHost.mount(component, props, root, options)
          }),
          Layer.launch
        )
      }
      const registration = yield* guestRegistration.signUpWithEmailFromSettings
      return yield* Match.value(registration).pipe(
        Match.discriminatorsExhaustive("mode")({
          legacy: ({ component }) =>
            BrowserHost.mount(component, props, root, options),
          detailed: ({ component }) =>
            BrowserHost.mount(component, props, root, options)
        }),
        Layer.launch
      )
    }).pipe(Effect.provide(registrationLayer))
    Effect.runFork(app)
  } else if (url.pathname === signInPath) {
    const legacyRecoveryHref =
      recoveryEnabled && isCleanPage(url, signInPath)
        ? passwordRecoveryOtpPath
        : undefined
    const recoveryHref = launcher
      ? launcherLink(url, forgotOtpHref)
      : forgotOtpHref
    const props = {
      exampleLayout: true,
      ...(launcher && {
        githubEnabled: root.dataset["github"] === "true",
        signUpHref: launcherLink(url, publicSignUpPath),
        ...(authRoot.magicLink && {
          magicLinkHref: launcherLink(url, authRoot.magicLink.href)
        }),
        ...(authRoot.emailOtp?.signInHref && {
          emailCodeHref: launcherLink(url, authRoot.emailOtp.signInHref)
        })
      }),
      phoneNumberHref: authRoot.phoneNumber?.signInHref,
      recoveryHref: authRoot.emailOtpFlows?.recovery
        ? recoveryHref
        : legacyRecoveryHref
    }
    const deviceDestination =
      fixtureEnabled && authRoot.deviceAuthorization
        ? deviceReturn(url, authRoot.deviceAuthorization)
        : undefined
    const signedIn = () => {
      if (deviceDestination) {
        window.location.replace(deviceDestination)
        return
      }
      window.location.assign(destination)
    }

    const app = Layer.unwrap(
      Effect.map(createSignInFlow(launcher), (SignIn) =>
        BrowserHost.mount(SignIn, props, root, {
          onEmit: ChallengeSignInEvent.match({
            SignedIn: signedIn,
            ChallengeRequired: ({ methods }) => {
              if (deviceDestination && Option.isSome(authRoot.plugin)) {
                // Keep the validated return in this document only, never in challenge storage.
                const plugin = authRoot.plugin.value
                window.history.replaceState(
                  null,
                  "",
                  twoFactorContinuationPath(plugin)
                )
                const challenge = BrowserHost.mount(
                  TwoFactorChallenge,
                  {
                    methods: plugin.backupCodes
                      ? [...methods, "backup-code"]
                      : methods,
                    signInPath,
                    codeLength: plugin.codeLength,
                    trustDevice: plugin.trustDevice,
                    localization: plugin.localization
                  },
                  root,
                  {
                    head: false,
                    onEmit: Match.valueTags({
                      Ended: ({ abandoned }) => {
                        if (abandoned) window.location.replace(signInPath)
                      },
                      Confirmed: signedIn
                    })
                  }
                )
                Effect.runFork(
                  Fiber.interrupt(signInFiber).pipe(
                    Effect.andThen(Layer.launch(challenge))
                  )
                )
                return
              }
              continueTwoFactorSignIn(
                root,
                authRoot,
                methods,
                challengeSource,
                enabled,
                acceptInvitationHref
              )
            }
          })
        })
      )
    )

    const signInFiber = app.pipe(
      Layer.provide(
        Layer.mergeAll(
          authRoot.settings,
          authRoot.guestLayer,
          signInEmailLayer(client),
          signInUsernameLayer(client)
        )
      ),
      Layer.launch,
      Effect.runFork
    )
  }
}

start()
