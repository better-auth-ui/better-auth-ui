import {
  RequestEntryEmailOtpOutcome,
  SignInEmailOtpOutcome
} from "@better-auth-ui/effect-ui"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

const Secret = Schema.Redacted(Schema.String)

export const EmailOtpMessage = UiSchema.TaggedEnum({
  ConfirmedEthereum: {},
  EditedEmail: { email: Secret },
  RequestedCode: {},
  RequestedResend: {},
  SettledRequest: { outcome: RequestEntryEmailOtpOutcome },
  EditedCode: { code: Secret },
  SubmittedCode: { code: Secret },
  SettledSignIn: { outcome: SignInEmailOtpOutcome },
  ChangedEmail: {},
  TickedCooldown: {}
})

export const EmailOtpEvent = UiSchema.TaggedEnum({ SignedIn: {} })

export const EmailOtpDefinition = Html.component({
  name: "EmailOtp",
  props: Schema.Struct({
    initialEmail: Schema.optional(Secret),
    className: Schema.optional(Schema.String),
    socialLayout: Schema.optional(
      Schema.Literals(["auto", "vertical", "horizontal", "grid"])
    ),
    socialPosition: Schema.optional(Schema.Literals(["top", "bottom"])),
    socialProviders: Schema.optional(
      Schema.Array(Schema.Struct({ name: Schema.String, href: Schema.String }))
    ),
    signUpHref: Schema.optional(Schema.String)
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
  message: EmailOtpMessage,
  events: EmailOtpEvent,
  restore: false
})

export function validEntryCode(code: string, length: number) {
  return code.length === length && /^\d+$/u.test(code)
}
