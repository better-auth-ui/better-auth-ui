import type { TwoFactorLocalization } from "@better-auth-ui/core/plugins/two-factor"
import {
  clearTwoFactorMethods,
  parseTwoFactorMethods,
  storeTwoFactorMethods,
  TWO_FACTOR_METHODS_STORAGE_KEY,
  type TwoFactorMethod
} from "./lib/auth/two-factor-methods"
import { Effect, Layer, Match, Option } from "effect"
import type { ExampleAuthRoot } from "./two-factor-root"
import { BrowserHost } from "effect/ui/html"
import { TwoFactorChallenge } from "./components/auth/security-two-factor-challenge/two-factor-challenge"
import type { ChallengeMethod } from "./components/auth/security-two-factor-challenge/challenge-card"
import {
  twoFactorDestinationAfterSignIn,
  twoFactorDestinationPaths,
  type TwoFactorDestination
} from "./auth-redirect"
import { isCleanPage } from "./password-recovery-otp-route"
import {
  readInvitationSignInReturn,
  readInvitationTarget
} from "./invitation-auth-route"
import { publicSignInPath as signInPath } from "./public-navigation-meta"

export const twoFactorContinuationPath = (plugin: {
  readonly viewPaths: { readonly auth: { readonly twoFactor: string } }
}) => `/auth/${plugin.viewPaths.auth.twoFactor}`
const destinationKey = "effectcn.two-factor-destination"

export function beginTwoFactorContinuation(
  methods: readonly TwoFactorMethod[],
  signInUrl: URL,
  fixtureEnabled: boolean,
  acceptInvitationHref?: string
) {
  storeTwoFactorMethods(methods)
  const invitation =
    fixtureEnabled && acceptInvitationHref !== undefined
      ? readInvitationSignInReturn(signInUrl, acceptInvitationHref)
      : undefined
  const destination =
    invitation ?? twoFactorDestinationAfterSignIn(signInUrl, fixtureEnabled)
  try {
    if (destination !== "account") {
      sessionStorage.setItem(destinationKey, destination)
    } else {
      sessionStorage.removeItem(destinationKey)
    }
  } catch {
    // If storage is unavailable, a successful continuation defaults to Account.
  }
}

export function continueTwoFactorSignIn(
  element: HTMLElement,
  root: ExampleAuthRoot,
  methods: readonly TwoFactorMethod[],
  signInUrl: URL,
  fixtureEnabled: boolean,
  acceptInvitationHref?: string
) {
  if (Option.isNone(root.plugin)) {
    const alert = document.createElement("p")
    alert.setAttribute("role", "alert")
    alert.textContent = "Two-factor sign-in is not configured."
    element.replaceChildren(alert)
    return
  }
  beginTwoFactorContinuation(
    methods,
    signInUrl,
    fixtureEnabled,
    acceptInvitationHref
  )
  window.location.assign(twoFactorContinuationPath(root.plugin.value))
}

function challengeDestination(acceptInvitationHref: string | undefined) {
  let destination: TwoFactorDestination = "account"
  try {
    const stored = sessionStorage.getItem(destinationKey)
    if (
      stored !== null &&
      acceptInvitationHref !== undefined &&
      readInvitationTarget(stored, acceptInvitationHref) !== undefined
    ) {
      return stored
    }
    if (stored === "security") destination = "security"
  } catch {
    // Keep the default when storage is unavailable.
  }
  return twoFactorDestinationPaths[destination]
}

function clearContinuation() {
  clearTwoFactorMethods()
  try {
    sessionStorage.removeItem(destinationKey)
  } catch {
    // The provider challenge cookie stays owned by Better Auth.
  }
}

function challengeMethods(): readonly TwoFactorMethod[] {
  // The shared reader widens an empty list. An explicit empty list in this flow
  // should offer only backup recovery, not advertise unavailable methods.
  try {
    const stored = sessionStorage.getItem(TWO_FACTOR_METHODS_STORAGE_KEY)
    return stored === null
      ? ["totp"]
      : parseTwoFactorMethods(JSON.parse(stored))
  } catch {
    return ["totp"]
  }
}

export function mountTwoFactorContinuation(
  root: HTMLElement,
  {
    emailEnabled,
    plugin,
    acceptInvitationHref
  }: {
    readonly plugin: {
      readonly viewPaths: { readonly auth: { readonly twoFactor: string } }
      readonly localization?: Partial<TwoFactorLocalization>
      readonly codeLength: number
      readonly trustDevice: boolean
      readonly backupCodes: boolean
    }
    readonly emailEnabled: boolean
    readonly acceptInvitationHref?: string | undefined
  }
) {
  const path = twoFactorContinuationPath(plugin)
  if (!isCleanPage(new URL(window.location.href), path)) {
    window.location.replace(path)
    return () => {}
  }

  document.title = "Two-Factor Authentication · EffectCN Example"
  root.className = "grid min-h-svh place-items-center px-4"

  const destinationPath = challengeDestination(acceptInvitationHref)
  const methods: ChallengeMethod[] = challengeMethods().filter(
    (method) => method !== "otp" || emailEnabled
  )
  if (plugin.backupCodes) methods.push("backup-code")

  const props = {
    methods,
    signInPath,
    ...(plugin.localization && { localization: plugin.localization }),
    codeLength: plugin.codeLength,
    trustDevice: plugin.trustDevice
  }
  return BrowserHost.mount(TwoFactorChallenge, props, root, {
    head: false,
    onEmit: Match.valueTags({
      Ended: ({ abandoned }) => {
        clearContinuation()
        if (abandoned) window.location.assign(signInPath)
      },
      Confirmed: () => {
        window.location.replace(destinationPath)
      }
    })
  }).pipe(Layer.launch, Effect.runFork)
}
