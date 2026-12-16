import {
  RequestEntryEmailOtpOutcome,
  VerifySignUpEmailOtpOutcome
} from "@better-auth-ui/effect-ui"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

const Secret = Schema.Redacted(Schema.String)

export const VerifyEmailOtpMessage = UiSchema.TaggedEnum({
  EditedEmail: { email: Secret },
  RequestedCode: {},
  RequestedResend: {},
  SettledRequest: { outcome: RequestEntryEmailOtpOutcome },
  EditedCode: { code: Secret },
  SubmittedCode: { code: Secret },
  SettledVerification: { outcome: VerifySignUpEmailOtpOutcome },
  ChangedEmail: {},
  TickedCooldown: {}
})

export const VerifyEmailOtpEvent = UiSchema.TaggedEnum({
  Verified: {},
  RequestAcknowledged: { email: Secret },
  ChangedEmail: {}
})

export const VerifyEmailOtpDefinition = Html.component({
  name: "VerifySignUpEmailOtp",
  props: Schema.Struct({
    className: Schema.optional(Schema.String),
    signInHref: Schema.optional(Schema.String),
    pendingEmail: Schema.optional(Secret)
  }),
  model: Schema.Struct({
    phase: Schema.Literals([
      "entry",
      "sending",
      "challenge",
      "resending",
      "verifying",
      "confirmed"
    ]),
    email: Secret,
    code: Secret,
    cooldown: Schema.Number,
    error: Schema.String
  }),
  message: VerifyEmailOtpMessage,
  events: VerifyEmailOtpEvent,
  restore: false
})
