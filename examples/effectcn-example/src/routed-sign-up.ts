import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { Schema } from "effect"
import { rejectedSignUpToast } from "./components/auth/error-toaster"
import {
  RoutedEmailSignUp,
  RoutedUsernameSignUp,
  signUpUnconfirmedCopy
} from "./components/auth/sign-up"
import type { signupEmailOtpOffer } from "./signup-email-otp-offer"
import {
  signUpProps,
  GuestSignUpEvent as SignUpEvent,
  RoutedOfferSignUpEvent,
  OfferSignUpEvent
} from "./components/auth/sign-up/definition"
import { toaster } from "./components/ui/toaster"

import { UsernameFieldOptions } from "./components/auth/username-field"

const props = Schema.Struct({
  githubEnabled: signUpProps.fields.githubEnabled,
  magicEntry: signUpProps.fields.magicEntry,
  emailCodeEntry: signUpProps.fields.emailCodeEntry,
  signInHref: Schema.String,
  guestLabel: Schema.optionalKey(Schema.String),
  usernameOptions: Schema.optionalKey(UsernameFieldOptions)
})

const toastId = "routed-sign-up-unconfirmed"

const FormMessage = UiSchema.TaggedEnum({
  SignedIn: {},
  Accepted: {},
  GuestSignedIn: {},
  StartedAttempt: {},
  ReceivedUnconfirmedOutcome: {}
})

// Place the lifecycle receiver inside the provider's closure. Shared sends
// only reach owners above the receiver, not a provider rendered alongside it.
const SignUpForm = Html.component({
  name: "RoutedSignUpForm",
  props,
  model: Schema.Null,
  message: FormMessage,
  events: SignUpEvent,
  restore: false
}).make({
  init: () => null,
  update: {
    SignedIn: ($) => $.emit(SignUpEvent.SignedIn()),
    Accepted: ($) => $.emit(SignUpEvent.Accepted()),

    GuestSignedIn: ($) => $.emit(SignUpEvent.GuestSignedIn()),

    StartedAttempt: ($) =>
      $.send(ToastProvider, { _tag: "RequestedClose", id: toastId }),

    ReceivedUnconfirmedOutcome: ($) =>
      $.send(
        ToastProvider,
        rejectedSignUpToast({ id: toastId, title: signUpUnconfirmedCopy })
      )
  },
  view: (h) =>
    (h.props.usernameOptions ? RoutedUsernameSignUp : RoutedEmailSignUp)(h, {
      props: { ...h.props, exampleLayout: true },
      onEmit: {
        SignedIn: () => FormMessage.SignedIn(),
        Accepted: () => FormMessage.Accepted(),
        GuestSignedIn: () => FormMessage.GuestSignedIn(),
        AttemptStarted: () => FormMessage.StartedAttempt(),
        Unconfirmed: () => FormMessage.ReceivedUnconfirmedOutcome()
      }
    })
})

// The offer receiver also belongs beneath the toast provider so routed failures
// retain the same feedback without changing the installed wrapper's events.
export function routedOfferForm(
  Form: NonNullable<ReturnType<typeof signupEmailOtpOffer>>["routed"]
) {
  return Html.component({
    name: "RoutedSignupOfferReceiver",
    props,
    model: Schema.Null,
    message: RoutedOfferSignUpEvent,
    events: OfferSignUpEvent,
    restore: false
  }).make({
    init: () => null,
    update: {
      SignedIn: ($) => $.emit(OfferSignUpEvent.SignedIn()),
      Accepted: ($) => $.emit(OfferSignUpEvent.Accepted()),
      GuestSignedIn: ($) => $.emit(OfferSignUpEvent.GuestSignedIn()),
      ManualVerificationOffered: ($, { email }) =>
        $.emit(OfferSignUpEvent.ManualVerificationOffered({ email })),
      AttemptStarted: ($) =>
        $.send(ToastProvider, { _tag: "RequestedClose", id: toastId }),
      Unconfirmed: ($) =>
        $.send(
          ToastProvider,
          rejectedSignUpToast({ id: toastId, title: signUpUnconfirmedCopy })
        )
    },
    view: (h) =>
      Form(h, {
        props: { ...h.props, exampleLayout: true },
        onEmit: {
          SignedIn: () => RoutedOfferSignUpEvent.SignedIn(),
          Accepted: () => RoutedOfferSignUpEvent.Accepted(),
          GuestSignedIn: () => RoutedOfferSignUpEvent.GuestSignedIn(),
          ManualVerificationOffered: ({ email }) =>
            RoutedOfferSignUpEvent.ManualVerificationOffered({ email }),
          AttemptStarted: () => RoutedOfferSignUpEvent.AttemptStarted(),
          Unconfirmed: () => RoutedOfferSignUpEvent.Unconfirmed()
        }
      })
  })
}

const RoutedMessage = SignUpEvent

export const RoutedSignUp = Html.component({
  name: "RoutedSignUp",
  props,
  model: Schema.Null,
  message: RoutedMessage,
  events: SignUpEvent,
  restore: false
}).make({
  init: () => null,
  update: {
    SignedIn: ($) => $.emit(SignUpEvent.SignedIn()),
    Accepted: ($) => $.emit(SignUpEvent.Accepted()),
    GuestSignedIn: ($) => $.emit(SignUpEvent.GuestSignedIn())
  },
  view: (h) =>
    toaster(h, () =>
      SignUpForm(h, {
        props: h.props,
        onEmit: {
          SignedIn: () => RoutedMessage.SignedIn(),
          Accepted: () => RoutedMessage.Accepted(),
          GuestSignedIn: () => RoutedMessage.GuestSignedIn()
        }
      })
    )
})
