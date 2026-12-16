import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { Schema } from "effect"

const ErrorNotice = UiSchema.TaggedEnum({
  RejectedSignUp: {},
  SignUpRejected: {}
})

export const rejectedSignUpToast = ({
  id,
  title
}: {
  readonly id: string
  readonly title: string
}) =>
  ({
    _tag: "RequestedAdd",
    toast: { id, title, type: "error", priority: "low" }
  }) as const

export const signUpErrorToast = (id: string, title: string) =>
  rejectedSignUpToast({ id, title })

const Def = Html.component({
  name: "ErrorToaster",
  props: Schema.Struct({ signUpRejected: Schema.String }),
  model: Schema.Null,
  message: ErrorNotice,
  shares: { value: () => true, receives: ["RejectedSignUp", "SignUpRejected"] },
  restore: false
})

const rejected = Def.update("RejectedSignUp", ($) =>
  $.send(
    ToastProvider,
    rejectedSignUpToast({
      id: "auth-sign-up-rejected",
      title: $.props.signUpRejected
    })
  )
)

// Only sanitized view signals enter the toast provider.
export const ErrorToaster = Def.make({
  init: () => null,
  update: {
    RejectedSignUp: rejected,

    SignUpRejected: ($) => rejected($, ErrorNotice.RejectedSignUp())
  },
  parts: () => ({})
})
