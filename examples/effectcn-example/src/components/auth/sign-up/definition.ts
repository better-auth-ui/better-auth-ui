import {
  localization,
  SignUpEmailDetailedOutcome,
  type SignUpFieldValues,
  SignUpOutcome
} from "@better-auth-ui/effect-ui"
import {
  type GuestMessage,
  GuestPhase,
  guestMessages
} from "../anonymous/anonymous-button"
import { UsernameFieldOptions } from "../username-field"
import type { AdditionalField } from "@better-auth-ui/core"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { type Redacted, Schema } from "effect"

const passwordMessages = {
  OneTapRejected: { message: Schema.Redacted(Schema.String) },
  ConfirmedOneTap: {},
  ...guestMessages,
  ToggledPassword: {},
  EditedPassword: {}
}

const interactionMessages = {
  Submitted: {
    name: Schema.Redacted(Schema.String),
    email: Schema.Redacted(Schema.String),
    username: Schema.Redacted(Schema.String),
    password: Schema.Redacted(Schema.String)
  },
  ...passwordMessages
}

const additionalFieldValues = Schema.optionalKey(
  Schema.Redacted(
    Schema.Record(
      Schema.String,
      Schema.Union([Schema.String, Schema.Boolean, Schema.Null])
    )
  )
)

const configuredUsernameMessages = {
  ...passwordMessages,
  Submitted: {
    ...interactionMessages.Submitted,
    displayUsername: Schema.optionalKey(Schema.Redacted(Schema.String)),
    additionalFields: additionalFieldValues
  }
}

const emailInteractionMessages = {
  ...passwordMessages,
  Submitted: {
    name: interactionMessages.Submitted.name,
    email: interactionMessages.Submitted.email,
    password: interactionMessages.Submitted.password,
    additionalFields: additionalFieldValues
  }
}

export const SignUpMessage = UiSchema.TaggedEnum({
  ...interactionMessages,
  Settled: { outcome: SignUpOutcome }
})

export const ConfiguredSignUpMessage = UiSchema.TaggedEnum({
  ...configuredUsernameMessages,
  Settled: { outcome: SignUpOutcome }
})

export const DetailedSignUpMessage = UiSchema.TaggedEnum({
  ...configuredUsernameMessages,
  Settled: { outcome: SignUpEmailDetailedOutcome }
})

const manualAddress = { email: Schema.Redacted(Schema.String) }
export const ManualVerificationOffer = Schema.TaggedStruct(
  "ManualVerificationOffered",
  manualAddress
)
export const OfferSignUpMessage = UiSchema.TaggedEnum({
  ...configuredUsernameMessages,
  Settled: { outcome: Schema.Union([SignUpOutcome, ManualVerificationOffer]) }
})

export const EmailOfferSignUpMessage = UiSchema.TaggedEnum({
  ...emailInteractionMessages,
  Settled: { outcome: Schema.Union([SignUpOutcome, ManualVerificationOffer]) }
})

export const OfferSignUpEvent = UiSchema.TaggedEnum({
  SignedIn: {},
  Accepted: {},
  GuestSignedIn: {},
  ManualVerificationOffered: manualAddress
})
export const RoutedOfferSignUpEvent = UiSchema.TaggedEnum({
  SignedIn: {},
  Accepted: {},
  GuestSignedIn: {},
  ManualVerificationOffered: manualAddress,
  AttemptStarted: {},
  Unconfirmed: {}
})

export const EmailSignUpMessage = UiSchema.TaggedEnum({
  ...emailInteractionMessages,
  Settled: { outcome: SignUpOutcome }
})

export const DetailedEmailSignUpMessage = UiSchema.TaggedEnum({
  ...emailInteractionMessages,
  Settled: { outcome: SignUpEmailDetailedOutcome }
})

export const SignUpEvent = UiSchema.TaggedEnum({ Accepted: {} })
export const GuestSignUpEvent = UiSchema.TaggedEnum({
  SignedIn: {},
  Accepted: {},
  GuestSignedIn: {}
})

export const RoutedSignUpEvent = UiSchema.TaggedEnum({
  SignedIn: {},
  GuestSignedIn: {},
  Accepted: {},
  AttemptStarted: {},
  Unconfirmed: {}
})

export const signUpUnconfirmedCopy = "Could not confirm sign-up."

export const copy = localization.auth
export const minPasswordLength = 8
export const maxPasswordLength = 128

export type FormFields = Readonly<globalThis.Record<string, string>>
export type ConfiguredFields = readonly AdditionalField[]
export type EmailSubmission = {
  readonly name: Redacted.Redacted
  readonly email: Redacted.Redacted
  readonly password: Redacted.Redacted
  readonly additionalFields?: Redacted.Redacted<SignUpFieldValues>
}
export type ConfiguredSubmission = EmailSubmission & {
  readonly displayUsername?: Redacted.Redacted
  readonly username: Redacted.Redacted
}
export type Submitted<Fields> = { readonly _tag: "Submitted" } & Fields
export type Message<Fields, Outcome> =
  | typeof GuestMessage.Type
  | typeof SignUpMessage.cases.OneTapRejected.Type
  | { readonly _tag: "ConfirmedOneTap" }
  | Submitted<Fields>
  | { readonly _tag: "ToggledPassword" }
  | { readonly _tag: "EditedPassword" }
  | { readonly _tag: "Settled"; readonly outcome: Outcome }

export const signUpProps = Schema.Struct({
  githubEnabled: Schema.optionalKey(Schema.Boolean),
  magicEntry: Schema.optional(
    Schema.Struct({ href: Schema.String, label: Schema.String })
  ),
  emailCodeEntry: Schema.optional(
    Schema.Struct({ href: Schema.String, label: Schema.String })
  ),
  guestLabel: Schema.optionalKey(Schema.String),
  usernameOptions: Schema.optionalKey(UsernameFieldOptions),
  exampleLayout: Schema.optional(Schema.Boolean),
  signInHref: Schema.optional(Schema.NullOr(Schema.String))
})

export type Props = typeof signUpProps.Type

export const Phase = UiSchema.TaggedEnum({
  Editing: {
    visible: Schema.Boolean,
    maybePasswordIssue: Schema.Option(Schema.String),
    promptError: Schema.optionalKey(Schema.Redacted(Schema.String)),
    failed: Schema.Boolean
  },
  Pending: {},
  Accepted: {}
})

const model = Schema.Struct({
  phase: Phase,
  guest: Schema.optionalKey(GuestPhase)
})
export type Model = typeof model.Type

export const signUpDefinition = <Name extends string, Msg, Event>({
  name,
  message,
  events
}: {
  readonly name: Name
  readonly message: Schema.Codec<Msg>
  readonly events: Schema.Codec<Event>
}) =>
  Html.component({
    name,
    props: signUpProps,
    model,
    message,
    events,
    restore: false
  })

export type Definition<Fields, Outcome, Event> = Pick<
  ReturnType<typeof signUpDefinition<string, Message<Fields, Outcome>, Event>>,
  "fragment" | "view" | "update"
>
export const acceptedOnly = { accepted: SignUpEvent.Accepted() }
