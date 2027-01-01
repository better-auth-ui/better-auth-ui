import {
  ConfirmAccountEmailChange,
  RequestAccountEmailChange
} from "@better-auth-ui/effect-ui"
import { Redacted } from "effect"
import { Command } from "effect/ui"
import {
  Account,
  AccountFormDef,
  Email,
  Message,
  Notice,
  Pending,
  visibleSection
} from "./shared-definition"
import {
  busy,
  canMutate,
  settledMutation,
  type FormHandlers
} from "./shared-update"

const emailSubmission = AccountFormDef.update(
  "SubmittedEmail",
  ($, { address }) => {
    const { account, email } = $.model
    if (
      !Account.is("Available")(account) ||
      !canMutate($.model) ||
      !visibleSection($.props, "email") ||
      !Email.is("Editing")(email)
    ) {
      return $.model
    }

    const newEmail = Redacted.value(address).trim().toLowerCase()
    if (
      newEmail === Redacted.value(account.snapshot).profile.email.toLowerCase()
    ) {
      return $.evolve({
        notice: Notice.Failed({ text: "Enter a different email address." })
      })
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(newEmail)) {
      return $.evolve({
        notice: Notice.Failed({ text: "Enter a valid email address." })
      })
    }

    return $.evolve({
      email: Email.Requesting({ address: Redacted.make(newEmail) }),
      notice: Notice.Quiet()
    }).run(
      RequestAccountEmailChange.make({ newEmail }).pipe(
        Command.map((result) =>
          Message.SettledEmailRequest({ confirmed: result === "confirmed" })
        )
      )
    )
  }
)

const codeSubmission = AccountFormDef.update("SubmittedCode", ($, { code }) => {
  const { email } = $.model
  if (
    !canMutate($.model) ||
    !visibleSection($.props, "email") ||
    !Email.is("Verifying")(email)
  ) {
    return $.model
  }
  if (!/^[0-9]{6}$/u.test(Redacted.value(code))) {
    return $.evolve({
      notice: Notice.Failed({ text: "Enter a six-digit code." })
    })
  }

  return $.evolve({
    pending: Pending.Mutating({ operation: "email" }),
    email: Email.Confirming({
      address: email.address,
      attempt: email.attempt
    }),
    notice: Notice.Quiet()
  }).run(
    ConfirmAccountEmailChange.make({
      newEmail: Redacted.value(email.address),
      code
    }).pipe(Command.map((result) => settledMutation(result)))
  )
})

export const emailUpdates: FormHandlers<
  | "SubmittedEmail"
  | "CancelledEmailChange"
  | "SettledEmailRequest"
  | "SubmittedCode",
  ConfirmAccountEmailChange | RequestAccountEmailChange
> = {
  SubmittedEmail: emailSubmission,

  CancelledEmailChange: AccountFormDef.update("CancelledEmailChange", ($) =>
    Email.is("Verifying")($.model.email) && !busy($.model)
      ? $.evolve({ email: Email.Editing(), notice: Notice.Quiet() })
      : $.model
  ),

  SettledEmailRequest: AccountFormDef.update(
    "SettledEmailRequest",
    ($, { confirmed }) => {
      const { email } = $.model
      if (!Email.is("Requesting")(email)) {
        return $.model
      }

      return confirmed
        ? $.evolve({
            email: Email.Verifying({ address: email.address, attempt: 0 })
          })
        : $.evolve({
            email: Email.Editing(),
            notice: Notice.Failed({
              text: "Could not send a verification code. Try again."
            })
          })
    }
  ),

  SubmittedCode: codeSubmission
}
