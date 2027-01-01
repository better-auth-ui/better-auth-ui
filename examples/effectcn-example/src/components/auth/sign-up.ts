import {
  AuthSettings,
  type CaptchaBinding,
  projectSignUpFields,
  readUsernameOptions,
  readMagicLinkOptions,
  readAnonymousOptions,
  type SignUpEmail,
  SignUpEmailDetailed,
  type SignUpWithEmail,
  type SignUpEmailDetailedOutcome,
  type SignUpOutcome,
  SignUpWithEmailDetailed
} from "@better-auth-ui/effect-ui"
import { oneTapSubscription } from "./one-tap"
import { Component } from "effect/ui"
import { Effect, Layer, Option, type Schema } from "effect"
import {
  acceptedOnly,
  type ConfiguredSubmission,
  type EmailSubmission,
  ConfiguredSignUpMessage,
  copy,
  DetailedEmailSignUpMessage,
  DetailedSignUpMessage,
  EmailSignUpMessage,
  RoutedSignUpEvent,
  GuestSignUpEvent,
  SignUpEvent,
  SignUpMessage,
  signUpDefinition
} from "./sign-up/definition"
import {
  submitDetailedEmail,
  submitDetailedUsername,
  submitEmail,
  submitUsername
} from "./sign-up/commands"
import { registrationInit } from "./sign-up/init"
import { registrationUpdate } from "./sign-up/update"
import { emailView, usernameView } from "./sign-up/view"

export {
  RoutedSignUpEvent,
  SignUpEvent,
  SignUpMessage,
  signUpUnconfirmedCopy
} from "./sign-up/definition"

export const registrationSubscriptions =
  (settings?: AuthSettings["Service"]) => () => [
    oneTapSubscription<
      | typeof SignUpMessage.cases.OneTapRejected.Type
      | typeof SignUpMessage.cases.ConfirmedOneTap.Type
    >({
      view: "signUp",
      settings,
      rejected: SignUpMessage.OneTapRejected,
      signedIn: SignUpMessage.ConfirmedOneTap()
    })
  ]

const plain = signUpDefinition({
  name: "SignUp",
  message: SignUpMessage,
  events: SignUpEvent
})

export const SignUp = plain.make({
  init: registrationInit(plain),
  subscriptions: registrationSubscriptions(),
  view: usernameView(plain, { meterCopy: copy, additionalFields: [] }),
  update: registrationUpdate<
    ConfiguredSubmission,
    typeof SignUpOutcome.Type,
    typeof SignUpEvent.Type,
    SignUpEmail
  >(plain, {
    submit: submitUsername,
    compromisedCopy: copy.passwordCompromised,
    events: acceptedOnly
  })
})

const routed = signUpDefinition({
  name: "RoutedUsernameSignUp",
  message: DetailedSignUpMessage,
  events: RoutedSignUpEvent
})

// The example route receives sanitized lifecycle events, not transport details.
export const RoutedUsernameSignUp = routed.make({
  init: registrationInit(routed),
  subscriptions: registrationSubscriptions(),
  view: usernameView(routed, { meterCopy: copy, additionalFields: [] }),
  update: registrationUpdate<
    ConfiguredSubmission,
    typeof SignUpEmailDetailedOutcome.Type,
    typeof RoutedSignUpEvent.Type,
    SignUpEmailDetailed
  >(routed, {
    submit: submitDetailedUsername,
    compromisedCopy: copy.passwordCompromised,
    events: {
      signedIn: RoutedSignUpEvent.SignedIn(),
      guestSignedIn: RoutedSignUpEvent.GuestSignedIn(),
      accepted: RoutedSignUpEvent.Accepted(),
      attemptStarted: RoutedSignUpEvent.AttemptStarted(),
      unconfirmed: RoutedSignUpEvent.Unconfirmed()
    }
  })
})

const routedEmail = signUpDefinition({
  name: "RoutedEmailSignUp",
  message: DetailedEmailSignUpMessage,
  events: RoutedSignUpEvent
})

export const RoutedEmailSignUp = routedEmail.make({
  init: registrationInit(routedEmail),
  subscriptions: registrationSubscriptions(),
  view: emailView(routedEmail, { meterCopy: copy, additionalFields: [] }),
  update: registrationUpdate<
    EmailSubmission,
    typeof SignUpEmailDetailedOutcome.Type,
    typeof RoutedSignUpEvent.Type,
    SignUpWithEmailDetailed
  >(routedEmail, {
    submit: submitDetailedEmail,
    compromisedCopy: copy.passwordCompromised,
    events: {
      signedIn: RoutedSignUpEvent.SignedIn(),
      guestSignedIn: RoutedSignUpEvent.GuestSignedIn(),
      accepted: RoutedSignUpEvent.Accepted(),
      attemptStarted: RoutedSignUpEvent.AttemptStarted(),
      unconfirmed: RoutedSignUpEvent.Unconfirmed()
    }
  })
})

export const viewOptions = (settings: AuthSettings["Service"]) => ({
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
  guestLabel: Option.getOrUndefined(readAnonymousOptions(settings))
    ?.localization.continueAsGuest,
  meterCopy:
    settings.emailAndPassword?.strengthMeter === false
      ? undefined
      : settings.localization.auth,
  additionalFields: projectSignUpFields(settings.additionalFields)
})

function configuredForms<E>(
  contract: {
    readonly schema: Schema.Codec<E>
    readonly accepted: E
    readonly signedIn?: E
    readonly guestSignedIn?: E
  },
  captcha?: CaptchaBinding
) {
  const configured = signUpDefinition({
    name: "SignUp",
    message: ConfiguredSignUpMessage,
    events: contract.schema
  })
  const detailedUsername = signUpDefinition({
    name: "SignUp",
    message: DetailedSignUpMessage,
    events: contract.schema
  })
  const legacyEmail = signUpDefinition({
    name: "SignUp",
    message: EmailSignUpMessage,
    events: contract.schema
  })
  const detailedEmail = signUpDefinition({
    name: "SignUp",
    message: DetailedEmailSignUpMessage,
    events: contract.schema
  })

  const signUpFromSettings = Effect.gen(function* () {
    const settings = yield* AuthSettings
    const maybeDetailedCommand =
      yield* Effect.serviceOption(SignUpEmailDetailed)

    const options = {
      ...viewOptions(settings),
      captcha,
      usernameOptions: Option.getOrUndefined(readUsernameOptions(settings))
    }
    const settingsLayer = Layer.succeed(AuthSettings, settings)
    return Option.match(maybeDetailedCommand, {
      onNone: () =>
        ({
          mode: "legacy",
          component: configured
            .make({
              init: registrationInit(configured),
              subscriptions: registrationSubscriptions(settings),
              view: usernameView(configured, options),
              update: registrationUpdate<
                ConfiguredSubmission,
                typeof SignUpOutcome.Type,
                E,
                SignUpEmail
              >(configured, {
                submit: submitUsername,
                guestLabel: options.guestLabel,
                compromisedCopy: copy.passwordCompromised,
                events: contract
              })
            })
            .pipe(Component.provide(settingsLayer))
        }) as const,
      onSome: (detailedCommand) => {
        const component = detailedUsername
          .make({
            init: registrationInit(detailedUsername),
            subscriptions: registrationSubscriptions(settings),
            view: usernameView(detailedUsername, options),
            update: registrationUpdate<
              ConfiguredSubmission,
              typeof SignUpEmailDetailedOutcome.Type,
              E,
              SignUpEmailDetailed
            >(detailedUsername, {
              submit: submitDetailedUsername,
              guestLabel: options.guestLabel,
              compromisedCopy: settings.localization.auth.passwordCompromised,
              events: contract
            })
          })
          .pipe(
            Component.provide(
              Layer.merge(
                settingsLayer,
                Layer.succeed(SignUpEmailDetailed, detailedCommand)
              )
            )
          )

        return { mode: "detailed", component } as const
      }
    })
  })

  const signUpWithEmailFromSettings = Effect.gen(function* () {
    const settings = yield* AuthSettings
    const maybeDetailedCommand = yield* Effect.serviceOption(
      SignUpWithEmailDetailed
    )

    const options = { ...viewOptions(settings), captcha }
    return Option.match(maybeDetailedCommand, {
      onNone: () =>
        ({
          mode: "legacy",
          component: legacyEmail.make({
            init: registrationInit(legacyEmail),
            subscriptions: registrationSubscriptions(settings),
            view: emailView(legacyEmail, options),
            update: registrationUpdate<
              EmailSubmission,
              typeof SignUpOutcome.Type,
              E,
              SignUpWithEmail
            >(legacyEmail, {
              submit: submitEmail,
              guestLabel: options.guestLabel,
              compromisedCopy: copy.passwordCompromised,
              events: contract
            })
          })
        }) as const,
      onSome: (detailedCommand) => {
        const component = detailedEmail
          .make({
            init: registrationInit(detailedEmail),
            subscriptions: registrationSubscriptions(settings),
            view: emailView(detailedEmail, options),
            update: registrationUpdate<
              EmailSubmission,
              typeof SignUpEmailDetailedOutcome.Type,
              E,
              SignUpWithEmailDetailed
            >(detailedEmail, {
              submit: submitDetailedEmail,
              guestLabel: options.guestLabel,
              compromisedCopy: settings.localization.auth.passwordCompromised,
              events: contract
            })
          })
          .pipe(
            Component.provide(
              Layer.succeed(SignUpWithEmailDetailed, detailedCommand)
            )
          )

        return { mode: "detailed", component } as const
      }
    })
  })

  return { signUpFromSettings, signUpWithEmailFromSettings }
}

export const signUpWithCaptcha = (captcha?: CaptchaBinding) =>
  configuredForms({ schema: SignUpEvent, ...acceptedOnly }, captcha)

export const { signUpFromSettings, signUpWithEmailFromSettings } =
  signUpWithCaptcha()
export const guestRegistration = configuredForms<typeof GuestSignUpEvent.Type>({
  schema: GuestSignUpEvent,
  accepted: GuestSignUpEvent.Accepted(),
  signedIn: GuestSignUpEvent.SignedIn(),
  guestSignedIn: GuestSignUpEvent.GuestSignedIn()
})
