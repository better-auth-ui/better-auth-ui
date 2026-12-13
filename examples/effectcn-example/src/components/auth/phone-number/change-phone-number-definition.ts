import { AccountPhoneState } from "@better-auth-ui/effect-ui"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { PrivatePhoneDraft, privateText } from "./phone-password-continuation"

const edit = {
  ownerId: privateText,
  current: Schema.NullOr(privateText),
  draft: PrivatePhoneDraft
}
export const Phase = UiSchema.TaggedEnum({
  Loading: {},
  SignedOut: {},
  Unavailable: {},
  Editing: edit,
  Sending: edit,
  Challenge: { ...edit, code: privateText },
  Verifying: edit,
  Confirming: edit,
  Removing: edit
})
const failures = ["signed-out", "unavailable", "rejected"] as const
export const ChangePhoneNumberMessage = UiSchema.TaggedEnum({
  Loaded: { state: AccountPhoneState },
  EditedPhone: { draft: PrivatePhoneDraft },
  EditedCode: { code: privateText },
  Submitted: {},
  SettledSend: { outcome: Schema.Literals(["acknowledged", ...failures]) },
  SettledVerify: { outcome: Schema.Literals(["updated", ...failures]) },
  OpenedRemoval: {},
  ConfirmedRemoval: {},
  SettledRemoval: { outcome: Schema.Literals(["removed", ...failures]) },
  Cancelled: {},
  RetriedRead: {}
})
export const Def = Html.component({
  name: "ChangePhoneNumber",
  props: Schema.Struct({
    className: Schema.optional(Schema.String),
    retryLabel: Schema.optional(Schema.String)
  }),
  model: Schema.Struct({
    phase: Phase,
    error: Schema.String,
    status: Schema.String
  }),
  message: ChangePhoneNumberMessage,
  restore: false
})
export function validCode(code: string, length: number) {
  return code.length === length && /^\d+$/u.test(code)
}
