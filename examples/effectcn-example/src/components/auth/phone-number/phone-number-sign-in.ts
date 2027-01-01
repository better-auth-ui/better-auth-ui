import { ethereumFromSettings, type EthereumAction } from "../sign-in-ethereum"
import { getPhoneNumberCountries } from "@better-auth-ui/core/plugins/phone-number"
import {
  AuthSettings,
  type PhoneNumberOptions,
  readPhoneNumberOptions,
  SendPhoneNumberOtp,
  SendPhoneNumberOtpOutcome,
  SignInPhoneNumber,
  SignInPhoneNumberOutcome,
  TwoFactorMethods,
  VerifyPhoneNumberOtp,
  VerifyPhoneNumberOtpOutcome
} from "@better-auth-ui/effect-ui"
import { Array, Effect, Match, Option, Redacted, Schema, Stream } from "effect"
import { Command, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { OTPField } from "effect/ui/kit"
import { Button } from "#ui/button"
import { inputVariants } from "#ui/input"
import { card, cardContent, cardHeader, cardTitle } from "../../ui/card"
import {
  initialPhoneNumberValue,
  internationalPhoneField
} from "./international-phone-field"

const Country = Schema.suspend(() =>
  Schema.Literals(
    Array.map(getPhoneNumberCountries("en"), (country) => country.code)
  )
)
const Draft = Schema.Redacted(
  Schema.Struct({
    country: Country,
    display: Schema.String,
    e164: Schema.optional(Schema.String),
    isValid: Schema.Boolean
  })
)
const Code = Schema.Redacted(Schema.String)
export const PhoneNumberSignInMessage = UiSchema.TaggedEnum({
  ConfirmedEthereum: {},
  SwitchedMode: {},
  ToggledPassword: {},
  SubmittedPassword: { password: Code, rememberMe: Schema.Boolean },
  SettledPassword: { outcome: SignInPhoneNumberOutcome },
  EditedPhone: { draft: Draft },
  RequestedCode: {},
  RequestedResend: {},
  SettledSend: { outcome: SendPhoneNumberOtpOutcome },
  EditedCode: { code: Code },
  SubmittedCode: { code: Code },
  SettledVerification: { outcome: VerifyPhoneNumberOtpOutcome },
  ChangedNumber: {},
  TickedCooldown: {}
})
const Message = PhoneNumberSignInMessage
export const PhoneNumberSignInEvent = UiSchema.TaggedEnum({
  SignedIn: {},
  ChallengeRequired: { methods: TwoFactorMethods }
})
const Phase = Schema.Literals([
  "entry",
  "password-entry",
  "password-pending",
  "continuing",
  "sending",
  "challenge",
  "resending",
  "verifying",
  "confirmed"
])
const Def = Html.component({
  name: "PhoneNumberSignIn",
  props: Schema.Struct({}),
  model: Schema.Struct({
    draft: Draft,
    code: Code,
    phase: Phase,
    visible: Schema.Boolean,
    cooldown: Schema.Number,
    error: Schema.String
  }),
  message: Message,
  events: PhoneNumberSignInEvent,
  restore: false
})

type Copy = Pick<
  AuthSettings["Service"]["localization"]["auth"],
  | "signIn"
  | "resendIn"
  | "resend"
  | "password"
  | "passwordPlaceholder"
  | "rememberMe"
  | "showPassword"
  | "hidePassword"
  | "fieldRequired"
>

function requestCode(phoneNumber: string) {
  return SendPhoneNumberOtp.make({
    phoneNumber: Redacted.make(phoneNumber)
  }).pipe(Command.map((outcome) => Message.SettledSend({ outcome })))
}

export function makePhoneNumberSignIn(
  options: PhoneNumberOptions,
  copy: Copy,
  ethereum?: EthereumAction
) {
  const labels = options.localization
  const validCode = (code: string) =>
    code.length === options.otpLength && /^\d+$/u.test(code)
  const phoneField = Def.fragment((h, model: typeof Def.model.Type) =>
    internationalPhoneField(h, {
      ...options,
      value: Redacted.value(model.draft),
      onChange: (value) => Message.EditedPhone({ draft: Redacted.make(value) }),
      disabled: model.phase !== "entry" && model.phase !== "password-entry",
      countryLabel: labels.country,
      phoneLabel: labels.phoneNumber,
      placeholder: labels.phoneNumberPlaceholder,
      error: model.error === labels.invalidPhoneNumber ? model.error : undefined
    })
  )
  const passwordField = Def.fragment((h, model: typeof Def.model.Type) => {
    const disabled = model.phase !== "password-entry"
    return h.div.class("grid gap-2").children(
      h.label.attr("for", h.id("password")).children(copy.password),
      h.div.class("flex gap-1").children(
        h.input
          .id(h.id("password"))
          .attrs({
            name: "password",
            type: model.visible ? "text" : "password",
            autocomplete: "current-password",
            required: "",
            placeholder: copy.passwordPlaceholder
          })
          .class(inputVariants())
          .disabled(disabled),
        Button(h, {
          variant: "ghost",
          props: { type: "button", disabled },
          onPress: Message.ToggledPassword()
        }).children(model.visible ? copy.hidePassword : copy.showPassword)
      ),
      h.label
        .class("flex items-center gap-2")
        .children(
          h.input
            .attrs({ type: "checkbox", name: "rememberMe" })
            .disabled(disabled),
          copy.rememberMe
        )
    )
  })
  const codeField = Def.fragment((h, model: typeof Def.model.Type) =>
    h.div.class("grid gap-2").children(
      h.label
        .attr("for", h.id("otp"))
        .class("text-sm font-medium")
        .children(labels.phoneCode),
      OTPField(h, {
        props: {
          id: h.id("otp"),
          value: model.code,
          name: "otp",
          length: options.otpLength,
          disabled: model.phase !== "challenge"
        },
        onEmit: {
          Updated: ({ value }) => Message.EditedCode({ code: value }),
          Completed: ({ value }) => Message.SubmittedCode({ code: value }),
          Rejected: () => undefined
        },
        view: (field) =>
          field
            .root(
              h.div.attr("aria-label", labels.phoneCode).class("flex gap-1")
            )
            .children(
              ...Array.makeBy(field.length, (index) =>
                field.input({
                  index,
                  element: h.input.class(
                    inputVariants({ class: "w-9 px-0 text-center" })
                  )
                })
              )
            )
      })
    )
  )
  return Def.make({
    init: () => ({
      phase: options.signIn ? "entry" : "password-entry",
      visible: false,
      draft: Redacted.make(initialPhoneNumberValue(options)),
      code: Redacted.make(""),
      error: "",
      cooldown: 0
    }),
    subscriptions: ({ model }) => [
      model.cooldown > 0 &&
        Subscription.make(
          "cooldown",
          Stream.tick("1 second").pipe(
            Stream.drop(1),
            Stream.as(Message.TickedCooldown())
          )
        )
    ],
    update: {
      ConfirmedEthereum: ($) =>
        $.model.phase === "entry" || $.model.phase === "password-entry"
          ? $.evolve({
              phase: "confirmed",
              draft: Redacted.make(initialPhoneNumberValue(options)),
              visible: false,
              error: ""
            }).emit(PhoneNumberSignInEvent.SignedIn())
          : $,

      EditedPhone: ($, { draft }) =>
        $.model.phase === "entry" || $.model.phase === "password-entry"
          ? $.evolve({ draft, error: "" })
          : $,

      SwitchedMode: ($) => {
        if (!options.signIn || !options.passwordSignIn) return $
        if ($.model.phase === "entry")
          return $.evolve({ phase: "password-entry", error: "" })
        if ($.model.phase === "password-entry")
          return $.evolve({ phase: "entry", visible: false, error: "" })
        return $
      },

      ToggledPassword: ($) =>
        $.model.phase === "password-entry"
          ? $.evolve({ visible: !$.model.visible })
          : $,

      SubmittedPassword: ($, { password, rememberMe }) => {
        if ($.model.phase !== "password-entry") return $
        const draft = Redacted.value($.model.draft)
        if (!draft.isValid || !draft.e164)
          return $.evolve({ error: labels.invalidPhoneNumber })
        if (!Redacted.value(password))
          return $.evolve({ error: copy.fieldRequired })
        return $.evolve({
          phase: "password-pending",
          visible: false,
          error: ""
        }).run(
          SignInPhoneNumber.make({
            phoneNumber: Redacted.make(draft.e164),
            password,
            rememberMe
          }).pipe(
            Command.map((outcome) => Message.SettledPassword({ outcome }))
          )
        )
      },

      SettledPassword: ($, { outcome }) => {
        if ($.model.phase !== "password-pending") return $
        return Match.value(outcome).pipe(
          Match.tagsExhaustive({
            Accepted: () =>
              $.evolve({
                phase: "confirmed",
                draft: Redacted.make(initialPhoneNumberValue(options))
              }).emit(PhoneNumberSignInEvent.SignedIn()),
            ChallengeRequired: ({ methods }) =>
              $.evolve({
                phase: "continuing",
                draft: Redacted.make(initialPhoneNumberValue(options))
              }).emit(PhoneNumberSignInEvent.ChallengeRequired({ methods })),
            VerificationRequired: () =>
              options.signIn
                ? $.evolve({ phase: "challenge", cooldown: 60 })
                : $.evolve({
                    phase: "password-entry",
                    error: "Phone number verification is required."
                  }),
            Rejected: ({ reason }) =>
              $.evolve({
                phase: "password-entry",
                error: {
                  credentials: "Invalid phone number or password.",
                  rateLimited: "Too many attempts. Try again later.",
                  unavailable: "Could not confirm sign-in. Try again."
                }[reason]
              })
          })
        )
      },

      RequestedCode: ($) => {
        if ($.model.phase !== "entry") return $
        const value = Redacted.value($.model.draft)
        if (!value.isValid || !value.e164)
          return $.evolve({ error: labels.invalidPhoneNumber })
        return $.evolve({ phase: "sending", error: "" }).run(
          requestCode(value.e164)
        )
      },

      RequestedResend: ($) => {
        const number = Redacted.value($.model.draft).e164
        if ($.model.phase !== "challenge" || $.model.cooldown > 0 || !number)
          return $
        return $.evolve({ phase: "resending", error: "" }).run(
          requestCode(number)
        )
      },

      SettledSend: ($, { outcome }) => {
        const phase = $.model.phase
        if (phase !== "sending" && phase !== "resending") return $
        if (outcome !== "acknowledged")
          return $.evolve({
            phase: phase === "sending" ? "entry" : "challenge",
            error: "Could not confirm the code request. Try again."
          })
        return $.evolve({
          phase: "challenge",
          cooldown: 60,
          error: "",
          code: Redacted.make("")
        })
      },

      EditedCode: ($, { code }) =>
        $.model.phase === "challenge" ? $.evolve({ code, error: "" }) : $,

      SubmittedCode: ($, { code }) => {
        const number = Redacted.value($.model.draft).e164
        if ($.model.phase !== "challenge" || !number) return $
        if (!validCode(Redacted.value(code)))
          return $.evolve({
            error: labels.codeLengthMismatch.replace(
              "{{length}}",
              globalThis.String(options.otpLength)
            )
          })
        return $.evolve({ phase: "verifying", error: "" }).run(
          VerifyPhoneNumberOtp.make({
            phoneNumber: Redacted.make(number),
            code,
            intent: "sign-in"
          }).pipe(
            Command.map((outcome) => Message.SettledVerification({ outcome }))
          )
        )
      },

      SettledVerification: ($, { outcome }) => {
        if ($.model.phase !== "verifying") return $
        if (outcome !== "signed-in")
          return $.evolve({
            phase: "challenge",
            code: Redacted.make(""),
            error: "Could not confirm sign-in. Try again."
          })
        return $.evolve({
          phase: "confirmed",
          draft: Redacted.make(initialPhoneNumberValue(options)),
          code: Redacted.make(""),
          cooldown: 0
        }).emit(PhoneNumberSignInEvent.SignedIn())
      },

      ChangedNumber: ($) =>
        $.model.phase === "challenge"
          ? $.evolve({
              phase: "entry",
              code: Redacted.make(""),
              error: "",
              cooldown: 0
            })
          : $,

      TickedCooldown: ($) =>
        $.model.cooldown > 0 ? $.evolve({ cooldown: $.model.cooldown - 1 }) : $
    },
    view: (h, model) => {
      const passwordMode =
        model.phase === "password-entry" || model.phase === "password-pending"
      const entering =
        model.phase === "entry" || model.phase === "sending" || passwordMode
      const label = passwordMode ? copy.signIn : labels.sendCode
      const recoveryPath = options.enabledViewPaths.phoneNumberForgotPassword
      const busy =
        model.phase === "password-pending" ||
        model.phase === "sending" ||
        model.phase === "resending" ||
        model.phase === "verifying"
      const confirmed =
        model.phase === "confirmed" || model.phase === "continuing"
      return card(h, { className: "w-full max-w-sm" }).children(
        cardHeader(h).children(
          cardTitle(h).children(copy.signIn),
          !entering &&
            !confirmed &&
            h.p
              .class("text-sm text-muted-foreground")
              .children(
                labels.codeSentTo.replace(
                  "{{phoneNumber}}",
                  Redacted.value(model.draft).display
                )
              )
        ),
        cardContent(h).children(
          confirmed
            ? h.p
                .attr("role", "status")
                .children(
                  model.phase === "confirmed"
                    ? "Signed in."
                    : "Continuing sign-in…"
                )
            : h.form
                .class("grid gap-4")
                .attrs({
                  "aria-label": copy.signIn,
                  "aria-busy": busy ? "true" : "false",
                  method: "post"
                })
                .on(
                  "submit",
                  ({ fields }) => {
                    if (passwordMode)
                      return Message.SubmittedPassword({
                        password: Redacted.make(fields["password"] ?? ""),
                        rememberMe: fields["rememberMe"] === "on"
                      })
                    if (entering) return Message.RequestedCode()
                    return Message.SubmittedCode({
                      code: Redacted.make(fields["otp"] ?? "")
                    })
                  },
                  { preventDefault: "always" }
                )
                .children(
                  entering ? phoneField(h, model) : codeField(h, model),
                  passwordMode && passwordField(h, model),
                  entering &&
                    ethereum?.Button(h, {
                      props: { disabled: busy },
                      onEmit: { SignedIn: () => Message.ConfirmedEthereum() }
                    }),
                  model.error &&
                    model.error !== labels.invalidPhoneNumber &&
                    h.p
                      .attr("role", "alert")
                      .class("text-sm text-destructive")
                      .children(model.error),
                  Button(h, {
                    props: {
                      type: "submit",
                      disabled:
                        busy ||
                        (!entering && !validCode(Redacted.value(model.code)))
                    }
                  }).children(entering ? label : labels.verifyCode),
                  entering &&
                    options.signIn &&
                    options.passwordSignIn &&
                    Button(h, {
                      variant: "outline",
                      props: { type: "button", disabled: busy },
                      onPress: Message.SwitchedMode()
                    }).children(
                      passwordMode
                        ? labels.useVerificationCode
                        : labels.usePassword
                    ),
                  passwordMode &&
                    recoveryPath &&
                    h.a
                      .attr("href", `/auth/${recoveryPath}`)
                      .class(
                        "text-center text-sm underline-offset-4 hover:underline"
                      )
                      .children(labels.forgotPassword),
                  !entering &&
                    Button(h, {
                      variant: "outline",
                      props: {
                        type: "button",
                        disabled: busy || model.cooldown > 0
                      },
                      onPress: Message.RequestedResend()
                    }).children(
                      model.cooldown > 0
                        ? copy.resendIn.replace(
                            "{{seconds}}",
                            globalThis.String(model.cooldown)
                          )
                        : copy.resend
                    ),
                  !entering &&
                    Button(h, {
                      variant: "ghost",
                      props: { type: "button", disabled: busy },
                      onPress: Message.ChangedNumber()
                    }).children(labels.useDifferentPhoneNumber)
                )
        )
      )
    }
  })
}

export const phoneNumberSignInFromSettings = Effect.map(
  AuthSettings,
  (settings) =>
    readPhoneNumberOptions(settings).pipe(
      Option.filter((options) => options.signIn || options.passwordSignIn),
      Option.map((options) =>
        makePhoneNumberSignIn(
          options,
          settings.localization.auth,
          ethereumFromSettings(settings)
        )
      )
    )
)
