import {
  AuthSettings,
  SignUpWithEmailOtpContinuation,
  signUpWithEmailOtpContinuationLayer,
  readEmailOtpOptions,
  readUsernameOptions,
  SignUpEmailOtpContinuation,
  SignUpEmailOtpContinuationOutcome,
  signUpEmailOtpContinuationLayer,
  type SignUpOutcome
} from "@better-auth-ui/effect-ui"
import { Layer, Option, type Redacted, Schema } from "effect"
import { Html } from "effect/ui/html"
import { Command, Component } from "effect/ui"
import { registrationSubscriptions, viewOptions } from "../sign-up"
import {
  ManualVerificationOffer,
  OfferSignUpEvent,
  OfferSignUpMessage,
  EmailOfferSignUpMessage,
  signUpProps,
  type EmailSubmission,
  RoutedOfferSignUpEvent,
  signUpDefinition,
  copy,
  type ConfiguredSubmission
} from "../sign-up/definition"
import { registrationInit } from "../sign-up/init"
import { registrationUpdate } from "../sign-up/update"
import { emailView, usernameView } from "../sign-up/view"

function toFormOutcome(
  outcome: typeof SignUpEmailOtpContinuationOutcome.Type,
  email: Redacted.Redacted
) {
  return SignUpEmailOtpContinuationOutcome.isAnyOf(["OfferManualVerification"])(
    outcome
  )
    ? ManualVerificationOffer.make({ email })
    : outcome
}
/** Separate components keep the optional event out of legacy contracts and history. */
export function signupEmailOtpOffer(
  settings: AuthSettings["Service"],
  policy?: { readonly requireEmailVerification: boolean }
) {
  const usernameOptions = Option.getOrUndefined(readUsernameOptions(settings))
  if (
    policy?.requireEmailVerification !== true ||
    !Option.getOrUndefined(readEmailOtpOptions(settings))?.emailVerification
  )
    return undefined
  const options = { ...viewOptions(settings), usernameOptions }
  const layer = Layer.mergeAll(
    Layer.succeed(AuthSettings, settings),
    signUpEmailOtpContinuationLayer(
      settings.authClient,
      policy,
      settings.additionalFields
    ),
    signUpWithEmailOtpContinuationLayer(
      settings.authClient,
      policy,
      settings.additionalFields
    )
  )
  function makeForm<E>(
    name: string,
    schema: Schema.Codec<E>,
    events: {
      accepted: E
      signedIn: E
      guestSignedIn: E
      manualVerificationOffered: (
        offer: typeof ManualVerificationOffer.Type
      ) => E
      attemptStarted?: E
      unconfirmed?: E
    }
  ) {
    const shell = Html.component({
      name,
      props: signUpProps,
      model: Schema.Null,
      message: schema,
      events: schema,
      restore: false
    })
    function usernameForm() {
      const def = signUpDefinition({
        name: `${name}Username`,
        message: OfferSignUpMessage,
        events: schema
      })
      return def.make({
        init: registrationInit(def),
        subscriptions: registrationSubscriptions(settings),
        view: usernameView(def, options),
        update: registrationUpdate<
          ConfiguredSubmission,
          typeof ManualVerificationOffer.Type | typeof SignUpOutcome.Type,
          E,
          SignUpEmailOtpContinuation
        >(def, {
          submit: ({ _tag: _, ...args }) =>
            SignUpEmailOtpContinuation.make(args).pipe(
              Command.map((outcome) =>
                OfferSignUpMessage.Settled({
                  outcome: toFormOutcome(outcome, args.email)
                })
              )
            ),
          events,
          guestLabel: options.guestLabel,
          compromisedCopy: copy.passwordCompromised
        })
      })
    }
    function emailForm() {
      const def = signUpDefinition({
        name: `${name}Email`,
        message: EmailOfferSignUpMessage,
        events: schema
      })
      return def.make({
        init: registrationInit(def),
        subscriptions: registrationSubscriptions(settings),
        view: emailView(def, options),
        update: registrationUpdate<
          EmailSubmission,
          typeof ManualVerificationOffer.Type | typeof SignUpOutcome.Type,
          E,
          SignUpWithEmailOtpContinuation
        >(def, {
          submit: ({ _tag: _, ...args }) =>
            SignUpWithEmailOtpContinuation.make(args).pipe(
              Command.map((outcome) =>
                EmailOfferSignUpMessage.Settled({
                  outcome: toFormOutcome(outcome, args.email)
                })
              )
            ),
          events,
          guestLabel: options.guestLabel,
          compromisedCopy: copy.passwordCompromised
        })
      })
    }
    const form = usernameOptions ? usernameForm() : emailForm()
    return shell
      .make({
        init: () => null,
        update: ($, event) => $.emit(event),
        view: (h) => form(h, { props: h.props, onEmit: (event) => event })
      })
      .pipe(Component.provide(layer))
  }
  return {
    document: makeForm<typeof OfferSignUpEvent.Type>(
      "DocumentVerificationOfferSignUp",
      OfferSignUpEvent,
      {
        accepted: OfferSignUpEvent.Accepted(),
        signedIn: OfferSignUpEvent.SignedIn(),
        guestSignedIn: OfferSignUpEvent.GuestSignedIn(),
        manualVerificationOffered: ({ email }) =>
          OfferSignUpEvent.ManualVerificationOffered({ email })
      }
    ),
    routed: makeForm<typeof RoutedOfferSignUpEvent.Type>(
      "RoutedVerificationOfferSignUp",
      RoutedOfferSignUpEvent,
      {
        accepted: RoutedOfferSignUpEvent.Accepted(),
        signedIn: RoutedOfferSignUpEvent.SignedIn(),
        guestSignedIn: RoutedOfferSignUpEvent.GuestSignedIn(),
        manualVerificationOffered: ({ email }) =>
          RoutedOfferSignUpEvent.ManualVerificationOffered({ email }),
        attemptStarted: RoutedOfferSignUpEvent.AttemptStarted(),
        unconfirmed: RoutedOfferSignUpEvent.Unconfirmed()
      }
    )
  }
}
