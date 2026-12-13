import {
  AuthSettings,
  readEmailOtpOptions,
  SendVerificationOtp,
  SendVerificationOtpOutcome,
  VerifyEmailOtp as VerifyCommand,
  VerifyEmailOtpOutcome
} from "@better-auth-ui/effect-ui"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Effect, Option, Redacted, Schema } from "effect"
import { Button } from "#ui/button"
import { card, cardContent, cardHeader, cardTitle } from "../ui/card"
import { inputVariants } from "#ui/input"

const legacy = {
  RequestedCode: {},
  Submitted: { code: Schema.Redacted(Schema.String) },
  Edited: {},
  SendSettled: { outcome: SendVerificationOtpOutcome },
  VerifySettled: { outcome: VerifyEmailOtpOutcome }
}
export const VerifyEmailOtpMessage = UiSchema.TaggedEnum(legacy)

export const VerifyEmailOtpEvent = UiSchema.TaggedEnum({ Verified: {} })

const message = UiSchema.TaggedEnum({
  ...legacy,
  SubmittedCode: legacy.Submitted,
  EditedCode: {},
  SettledCodeRequest: legacy.SendSettled,
  SettledVerification: legacy.VerifySettled
})

const legacyCopy = {
  title: "Verify your email",
  code: "Verification code",
  verify: "Verify Code",
  send: "Send Code",
  resend: "Resend Code",
  acknowledged: "Code request accepted.",
  sending: "Requesting a code…",
  checking: "Checking the code…",
  verified: "Email verified.",
  sendError: "Could not confirm the code request.",
  verifyError: "Could not confirm email verification.",
  invalid: "Enter a six-digit code."
}

const Phase = UiSchema.TaggedEnum({
  Ready: {
    feedback: Schema.Literals([
      "none",
      "acknowledged",
      "send-unconfirmed",
      "verify-unconfirmed",
      "invalid-code"
    ])
  },
  Requesting: {},
  Verifying: {},
  Verified: {}
})

const Def = Html.component({
  name: "VerifyEmailOtp",
  props: Schema.Struct({}),
  model: Schema.Struct({ requested: Schema.Boolean, phase: Phase }),
  message,
  events: VerifyEmailOtpEvent,
  restore: false
})

const edit = Def.update("EditedCode", ($) => {
  const { phase } = $.model
  return Phase.is("Ready")(phase) &&
    (phase.feedback === "invalid-code" ||
      phase.feedback === "verify-unconfirmed")
    ? $.evolve({ phase: Phase.Ready({ feedback: "none" }) })
    : $.model
})

const settledRequest = Def.update("SettledCodeRequest", ($, { outcome }) => {
  if (!Phase.is("Requesting")($.model.phase)) {
    return $.model
  }

  return outcome === "acknowledged"
    ? $.evolve({ phase: Phase.Ready({ feedback: outcome }), requested: true })
    : $.evolve({ phase: Phase.Ready({ feedback: "send-unconfirmed" }) })
})

const settledVerification = Def.update(
  "SettledVerification",
  ($, { outcome }) => {
    if (!Phase.is("Verifying")($.model.phase)) {
      return $.model
    }

    return outcome === "verified"
      ? $.evolve({ phase: Phase.Verified() }).emit(
          VerifyEmailOtpEvent.Verified()
        )
      : $.evolve({ phase: Phase.Ready({ feedback: "verify-unconfirmed" }) })
  }
)

function ownerVerification(otpLength: number, copy: typeof legacyCopy) {
  const codePattern = `[0-9]{${otpLength}}`
  const validCode = new globalThis.RegExp(`^(?:${codePattern})$`, "u")
  const submit = Def.update("SubmittedCode", ($, { code }) => {
    if (!Phase.is("Ready")($.model.phase) || !$.model.requested) {
      return $.model
    }

    if (!validCode.test(Redacted.value(code))) {
      return $.evolve({ phase: Phase.Ready({ feedback: "invalid-code" }) })
    }

    return $.evolve({ phase: Phase.Verifying() }).run(
      VerifyCommand.make({ code }).pipe(
        Command.map((outcome) => message.SettledVerification({ outcome }))
      )
    )
  })

  const codeForm = Def.fragment(
    (h, { requested, phase }: typeof Def.model.Type) => {
      const busy = Phase.is("Requesting")(phase) || Phase.is("Verifying")(phase)
      const locked = !Phase.is("Ready")(phase)
      const invalid =
        Phase.is("Ready")(phase) &&
        (phase.feedback === "invalid-code" ||
          phase.feedback === "verify-unconfirmed")

      return h.form
        .attrs({
          "aria-label": copy.title,
          "aria-busy": busy ? "true" : "false",
          method: "post"
        })
        .class("grid gap-4")
        .on(
          "submit",
          ({ fields }) =>
            message.SubmittedCode({
              code: Redacted.make(fields["code"] ?? "")
            }),
          { preventDefault: "always" }
        )
        .children(
          requested &&
            h.label.class("grid gap-2 text-sm font-medium").children(
              copy.code,
              h.input
                .attrs({
                  name: "code",
                  type: "text",
                  inputmode: "numeric",
                  autocomplete: "one-time-code",
                  spellcheck: "false",
                  autocapitalize: "none",
                  autocorrect: "off",
                  pattern: codePattern,
                  required: "",
                  readonly: locked ? "" : undefined,
                  "aria-invalid": invalid ? "true" : undefined
                })
                .class(inputVariants())
                .on("input", () => message.EditedCode())
            ),
          requested &&
            Button(h, { props: { type: "submit", disabled: locked } }).children(
              copy.verify
            ),
          Button(h, {
            props: { type: "button", disabled: locked },
            onPress: message.RequestedCode()
          }).children(requested ? copy.resend : copy.send)
        )
    }
  )

  const statuses = {
    none: "",
    acknowledged: copy.acknowledged,
    "send-unconfirmed": "",
    "verify-unconfirmed": "",
    "invalid-code": ""
  } satisfies globalThis.Record<
    Parameters<typeof Phase.Ready>[0]["feedback"],
    string
  >

  const alerts = {
    none: "",
    acknowledged: "",
    "send-unconfirmed": copy.sendError,
    "verify-unconfirmed": copy.verifyError,
    "invalid-code": copy.invalid
  } satisfies globalThis.Record<
    Parameters<typeof Phase.Ready>[0]["feedback"],
    string
  >

  const notices = Def.fragment((h, phase: typeof Phase.Type) => {
    const status = Phase.match(phase, {
      Ready: ({ feedback }) => statuses[feedback],
      Requesting: () => copy.sending,
      Verifying: () => copy.checking,
      Verified: () => copy.verified
    })
    const alert = Phase.is("Ready")(phase) ? alerts[phase.feedback] : ""

    return [
      h.div
        .attr("role", "status")
        .class(status ? "text-sm text-muted-foreground" : "sr-only")
        .children(status),
      h.div
        .attr("role", "alert")
        .class(alert ? "text-sm text-destructive" : "sr-only")
        .children(alert)
    ]
  })

  return Def.make({
    init: () => ({
      requested: false,
      phase: Phase.Ready({ feedback: "none" })
    }),
    update: {
      RequestedCode: ($) =>
        !Phase.is("Ready")($.model.phase)
          ? $.model
          : $.evolve({ phase: Phase.Requesting() }).run(
              SendVerificationOtp.make().pipe(
                Command.map((outcome) =>
                  message.SettledCodeRequest({ outcome })
                )
              )
            ),

      SubmittedCode: submit,

      EditedCode: edit,

      SettledCodeRequest: settledRequest,

      SettledVerification: settledVerification,

      Submitted: ($, { code }) => submit($, message.SubmittedCode({ code })),

      Edited: ($) => edit($, message.EditedCode()),

      SendSettled: ($, { outcome }) =>
        settledRequest($, message.SettledCodeRequest({ outcome })),

      VerifySettled: ($, { outcome }) =>
        settledVerification($, message.SettledVerification({ outcome }))
    },
    view: (h, model) =>
      card(h, { className: "w-full max-w-sm" }).children(
        cardHeader(h).children(cardTitle(h).children(copy.title)),
        cardContent(h)
          .class("grid gap-4")
          .children(codeForm(h, model), ...notices(h, model.phase))
      )
  })
}
export const VerifyEmailOtp = ownerVerification(6, legacyCopy)

export const accountVerifyEmailOtpFromSettings = Effect.map(
  AuthSettings,
  (settings) => {
    const maybeOptions = readEmailOtpOptions(settings)
    if (Option.isNone(maybeOptions) || !maybeOptions.value.emailVerification)
      return VerifyEmailOtp
    const { otpLength, localization: labels } = maybeOptions.value
    const { auth, errors } = settings.localization
    return ownerVerification(otpLength, {
      title: auth.verifyEmail,
      code: labels.code,
      verify: labels.verifyCode,
      send: labels.sendCode,
      resend: auth.resend,
      acknowledged: labels.code,
      sending: labels.sendCode,
      checking: labels.verifyCode,
      verified: labels.emailVerified,
      sendError: errors.generic,
      verifyError: errors.generic,
      invalid: labels.codeLengthMismatch.replace(
        "{{length}}",
        String(otpLength)
      )
    })
  }
)
