import { oneTapSubscription } from "./one-tap"
import {
  AuthSettings,
  type CaptchaBinding,
  readPhoneNumberOptions,
  readMagicLinkOptions,
  readUsernameOptions,
  readAnonymousOptions,
  readEmailOtpOptions,
  usernameLocalization,
  type SignInEmail,
  type SignInUsername
} from "@better-auth-ui/effect-ui"
import { Effect, Option } from "effect"
import { ethereumFromSettings } from "./sign-in-ethereum"
import { passkeyAction } from "./passkey-plugin"
import { submitEmail, submitUsernameOrEmail } from "./sign-in/commands"
import {
  SignInMessage,
  ChallengeSignInDefinition,
  ChallengeSignInEvent,
  type SignInPresentation
} from "./sign-in/definition"
import { signInInit } from "./sign-in/init"
import { signInUpdate } from "./sign-in/update"
import { signInView } from "./sign-in/view"

export { ChallengeSignInEvent } from "./sign-in/definition"

export function challengeSignIn(
  presentation: SignInPresentation,
  settings?: AuthSettings["Service"]
) {
  const { usernameCopy: copy, guestLabel } = presentation
  const passwordEnabled = settings?.emailAndPassword?.enabled !== false
  return ChallengeSignInDefinition.make({
    init: signInInit,
    subscriptions: () => [
      oneTapSubscription<typeof SignInMessage.Type>({
        view: "signIn",
        settings,
        rejected: SignInMessage.OneTapRejected,
        signedIn: SignInMessage.ConfirmedOneTap(),
        challenge: (methods) =>
          SignInMessage.OneTapChallengeRequired({ methods })
      })
    ],
    update: signInUpdate<
      SignInEmail | SignInUsername,
      typeof ChallengeSignInEvent.Type
    >({
      submit: copy ? submitUsernameOrEmail : submitEmail,
      passwordEnabled,
      copy: settings?.localization.auth,
      guestEnabled: guestLabel !== undefined,
      usernameEnabled: copy !== undefined,
      signedIn: ChallengeSignInEvent.SignedIn(),
      challengeRequired: (methods) =>
        ChallengeSignInEvent.ChallengeRequired({ methods })
    }),
    view: signInView({
      ...presentation,
      passwordEnabled,
      ...(settings && { localization: settings.localization })
    })
  })
}

export const ChallengeSignInWithUsername = challengeSignIn({
  usernameCopy: usernameLocalization
})

export const configuredSignIn = (captcha?: CaptchaBinding) =>
  Effect.map(AuthSettings, (settings) => {
    const phone = Option.getOrUndefined(readPhoneNumberOptions(settings))
    return challengeSignIn(
      {
        captcha: captcha?.widget(),
        passkey: passkeyAction(settings),
        ethereum: ethereumFromSettings(settings),
        magicEntry: readMagicLinkOptions(settings).pipe(
          Option.map((options) => ({
            href: `/auth/${options.viewPaths.auth.magicLink}`,
            label: settings.localization.auth.continueWith.replace(
              "{{provider}}",
              () => options.localization.magicLink
            )
          })),
          Option.getOrUndefined
        ),
        emailEntry: readEmailOtpOptions(settings).pipe(
          Option.filter(
            (options) => options.enabledViewPaths.emailOtp !== undefined
          ),
          Option.map((options) => ({
            href: `/auth/${options.viewPaths.auth.emailOtp}`,
            label: settings.localization.auth.continueWith.replace(
              "{{provider}}",
              () => options.localization.emailOtp
            )
          })),
          Option.getOrUndefined
        ),
        usernameCopy: Option.getOrUndefined(readUsernameOptions(settings))
          ?.localization,
        guestLabel: Option.getOrUndefined(readAnonymousOptions(settings))
          ?.localization.continueAsGuest,
        phoneLabel:
          phone?.enabledViewPaths.phoneNumber === undefined
            ? undefined
            : settings.localization.auth.continueWith.replace(
                "{{provider}}",
                phone.localization.phoneNumber
              )
      },
      settings
    )
  })

export const signInFromSettings = configuredSignIn()
