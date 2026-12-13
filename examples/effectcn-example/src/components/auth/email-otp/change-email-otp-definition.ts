import {
  ConfirmNewAddressOtpOutcome,
  RequestAddressOtpOutcome
} from "@better-auth-ui/effect-ui"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

const secret = Schema.Redacted(Schema.String)
const stage = Schema.Literals(["current", "new"])
const target = { newEmail: secret }
export const Phase = UiSchema.TaggedEnum({
  Loading: {},
  Unavailable: {},
  Editing: {},
  Sending: { ...target, back: Schema.Literals(["editing", "current", "new"]) },
  Challenge: { ...target, stage },
  CheckingCurrent: target,
  Confirming: target
})
export const ChangeEmailOtpMessage = UiSchema.TaggedEnum({
  ReadOwner: { owner: Schema.Option(secret) },
  RetriedRead: {},
  SubmittedAddress: { email: secret },
  SubmittedCode: { code: secret },
  RequestedResend: {},
  Cancelled: {},
  SettledRequest: { outcome: RequestAddressOtpOutcome },
  SettledConfirmation: { outcome: ConfirmNewAddressOtpOutcome }
})
export const ChangeEmailOtpEvent = UiSchema.TaggedEnum({ AccountChanged: {} })
export const Def = Html.component({
  name: "ChangeEmailOtp",
  props: Schema.Struct({ className: Schema.optionalKey(Schema.String) }),
  model: Schema.Struct({
    owner: secret,
    phase: Phase,
    notice: Schema.Literals([
      "none",
      "ack",
      "changed",
      "invalid",
      "length",
      "error"
    ]),
    revision: Schema.Number
  }),
  message: ChangeEmailOtpMessage,
  events: ChangeEmailOtpEvent,
  restore: false
})
export type ChangeEmailOtpProps = typeof Def.props.Type
