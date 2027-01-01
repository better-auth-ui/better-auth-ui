import { validateEmailAddress } from "@better-auth-ui/core"
import {
  AuthSettings,
  readEmailOtpOptions,
  RequestCurrentAddressOtp,
  RequestNewAddressOtp,
  ConfirmNewAddressOtp,
  type EmailOtpOptions
} from "@better-auth-ui/effect-ui"
import { Effect, Option, Redacted } from "effect"
import { Command } from "effect/ui"
import {
  ReadChangeAddressOwner,
  RequestSingleAddressOtp,
  ConfirmSingleAddressOtp
} from "./change-email-otp-commands"
import {
  Def,
  Phase,
  ChangeEmailOtpMessage as M,
  ChangeEmailOtpEvent
} from "./change-email-otp-definition"
import { changeEmailOtpView } from "./change-email-otp-view"

export { changeEmailOtpAccountLayer } from "./change-email-otp-commands"
export {
  ChangeEmailOtpEvent,
  ChangeEmailOtpMessage,
  type ChangeEmailOtpProps
} from "./change-email-otp-definition"

export function makeChangeEmailOtp(
  options: EmailOtpOptions,
  copy: AuthSettings["Service"]["localization"]
) {
  const read = () =>
    ReadChangeAddressOwner.make({
      verifiedOnly: options.verifyCurrentEmail
    }).pipe(Command.map((owner) => M.ReadOwner({ owner })))
  const send = (newEmail: Redacted.Redacted) =>
    options.verifyCurrentEmail
      ? RequestCurrentAddressOtp.make().pipe(
          Command.map((outcome) => M.SettledRequest({ outcome }))
        )
      : RequestSingleAddressOtp.make({ newEmail }).pipe(
          Command.map((outcome) => M.SettledRequest({ outcome }))
        )
  return Def.make({
    init: ($) =>
      $.set({
        phase: Phase.Loading(),
        owner: Redacted.make(""),
        notice: "none",
        revision: 0
      }).run(read()),
    update: {
      ReadOwner: ($, { owner }) => {
        if (!Phase.is("Loading")($.model.phase)) return $
        return Option.isSome(owner)
          ? $.evolve({ phase: Phase.Editing(), owner: owner.value })
          : $.evolve({ phase: Phase.Unavailable(), notice: "error" })
      },

      RetriedRead: ($) =>
        Phase.is("Unavailable")($.model.phase)
          ? $.evolve({ phase: Phase.Loading(), notice: "none" }).run(read())
          : $,

      SubmittedAddress: ($, { email }) => {
        if (!Phase.is("Editing")($.model.phase)) return $
        const address = Redacted.value(email).trim().toLowerCase()
        if (
          address === Redacted.value($.model.owner).toLowerCase() ||
          validateEmailAddress(address, {
            invalidMessage: copy.auth.invalidEmail,
            requiredMessage: copy.auth.fieldRequired
          })
        )
          return $.evolve({ notice: "invalid" })
        const newEmail = Redacted.make(address)
        return $.evolve({
          phase: Phase.Sending({ newEmail, back: "editing" }),
          notice: "none"
        }).run(send(newEmail))
      },

      RequestedResend: ($) => {
        const phase = $.model.phase
        if (!Phase.is("Challenge")(phase)) return $
        return $.evolve({
          phase: Phase.Sending({ newEmail: phase.newEmail, back: phase.stage }),
          notice: "none"
        }).run(send(phase.newEmail))
      },

      SettledRequest: ($, { outcome }) => {
        const phase = $.model.phase
        if (!Phase.is("Sending")(phase) && !Phase.is("CheckingCurrent")(phase))
          return $
        const { newEmail } = phase
        const next =
          Phase.is("Sending")(phase) && options.verifyCurrentEmail
            ? "current"
            : "new"
        if (outcome === "acknowledged")
          return $.evolve({
            phase: Phase.Challenge({ newEmail, stage: next }),
            revision: $.model.revision + 1,
            notice: "ack"
          })
        const back = Phase.is("CheckingCurrent")(phase) ? "current" : phase.back
        return $.evolve({
          phase:
            back === "editing"
              ? Phase.Editing()
              : Phase.Challenge({ newEmail, stage: back }),
          revision: $.model.revision + 1,
          notice: "error"
        })
      },

      Cancelled: ($) =>
        Phase.is("Challenge")($.model.phase)
          ? $.evolve({ phase: Phase.Editing(), notice: "none" })
          : $,

      SubmittedCode: ($, { code }) => {
        const phase = $.model.phase
        if (!Phase.is("Challenge")(phase)) return $
        const value = Redacted.value(code)
        if (value.length !== options.otpLength || !/^\d+$/u.test(value))
          return $.evolve({ notice: "length" })
        const { newEmail } = phase
        if (phase.stage === "current")
          return $.evolve({
            phase: Phase.CheckingCurrent({ newEmail }),
            notice: "none"
          }).run(
            RequestNewAddressOtp.make({ newEmail, currentCode: code }).pipe(
              Command.map((outcome) => M.SettledRequest({ outcome }))
            )
          )
        const confirming = $.evolve({
          phase: Phase.Confirming({ newEmail }),
          notice: "none"
        })
        return options.verifyCurrentEmail
          ? confirming.run(
              ConfirmNewAddressOtp.make({ newEmail, newCode: code }).pipe(
                Command.map((outcome) => M.SettledConfirmation({ outcome }))
              )
            )
          : confirming.run(
              ConfirmSingleAddressOtp.make({ newEmail, newCode: code }).pipe(
                Command.map((outcome) => M.SettledConfirmation({ outcome }))
              )
            )
      },

      SettledConfirmation: ($, { outcome }) => {
        const phase = $.model.phase
        if (!Phase.is("Confirming")(phase)) return $
        if (outcome !== "changed")
          return $.evolve({
            phase: Phase.Challenge({ newEmail: phase.newEmail, stage: "new" }),
            revision: $.model.revision + 1,
            notice: "error"
          })
        return $.evolve({
          phase: Phase.Editing(),
          owner: phase.newEmail,
          notice: "changed"
        }).emit(ChangeEmailOtpEvent.AccountChanged())
      }
    },
    view: changeEmailOtpView(options, copy)
  })
}
export const changeEmailOtpFromSettings = Effect.map(AuthSettings, (settings) =>
  readEmailOtpOptions(settings).pipe(
    Option.filter((options) => options.changeEmail),
    Option.map((options) => makeChangeEmailOtp(options, settings.localization))
  )
)
