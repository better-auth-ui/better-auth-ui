import { getEmailProviderLink } from "@better-auth-ui/core"
import { emailOtpLocalization } from "@better-auth-ui/core/plugins/email-otp"
import { Match, Redacted, Schema } from "effect"
import { Command, Mount, UiSchema, type View } from "effect/ui"
import { Html } from "effect/ui/html"
import { Button, buttonVariants } from "#ui/button"
import { card, cardContent, cardFooter } from "../../../ui/card"
import { renderPasswordStrengthMeter } from "../../password-strength-meter"
import {
  ChangeSecurityPassword,
  ReadSecurityAccounts,
  RequestSecurityPasswordReset,
  SecurityAccountsResult,
  SecurityMutationResult,
  SecurityPasswordResult
} from "./commands"
import { passwordProps } from "./configuration"
import {
  clearIssues,
  ObservePasswordValidation,
  type PasswordField,
  PasswordFieldSchema,
  PasswordIssues,
  passwordIssues
} from "./password-validation"
import {
  authCopy,
  feedback,
  heading,
  icon,
  reauthenticate,
  retry,
  settingsCopy
} from "./presentation"

export type ChangePasswordProps = typeof passwordProps.Type
const privateText = Schema.Redacted(Schema.String)

export const ChangePasswordEvent = UiSchema.TaggedEnum({
  PasswordChanged: {},
  PasswordResetCodeSent: { email: privateText }
})

const Account = UiSchema.TaggedEnum({
  Loading: {},
  Credential: {},
  Social: { email: Schema.NullOr(privateText) },
  Unavailable: {},
  ReauthenticationRequired: {}
})

const Operation = UiSchema.TaggedEnum({
  Ready: {},
  Changing: {},
  RequestingReset: {},
  LinkSent: {},
  CodeSent: {}
})

const Message = UiSchema.TaggedEnum({
  SettledRead: { account: Account },
  EstablishedPassword: {},
  RetriedRead: {},
  ToggledVisibility: { field: PasswordFieldSchema },
  EditedPassword: {
    field: PasswordFieldSchema,
    issues: PasswordIssues,
    hasConfirmation: Schema.Boolean
  },
  RejectedSubmission: { issues: PasswordIssues },
  SubmittedPassword: { currentPassword: privateText, newPassword: privateText },
  RequestedReset: {},
  SettledChange: { outcome: SecurityPasswordResult },
  SettledReset: { outcome: SecurityMutationResult }
})

const Def = Html.component({
  name: "ChangePassword",
  props: passwordProps,
  model: Schema.Struct({
    account: Account,
    operation: Operation,
    visible: Schema.Struct({
      currentPassword: Schema.Boolean,
      newPassword: Schema.Boolean,
      confirmPassword: Schema.Boolean
    }),
    issues: PasswordIssues,
    revision: Schema.Number,
    error: Schema.String,
    status: Schema.String
  }),
  message: Message,
  events: ChangePasswordEvent,
  restore: false
})

const hidden = {
  currentPassword: false,
  newPassword: false,
  confirmPassword: false
}
const fieldCopy = {
  currentPassword: {
    label: settingsCopy.currentPassword,
    placeholder: settingsCopy.currentPasswordPlaceholder
  },
  newPassword: {
    label: authCopy.newPassword,
    placeholder: authCopy.newPasswordPlaceholder
  },
  confirmPassword: {
    label: authCopy.confirmPassword,
    placeholder: authCopy.confirmPasswordPlaceholder
  }
}

const policyFor = (props: ChangePasswordProps) => ({
  confirmPassword: props.confirmPassword ?? false,
  minLength: props.minPasswordLength ?? 8,
  maxLength: props.maxPasswordLength ?? 128
})

const read = () =>
  ReadSecurityAccounts.make().pipe(
    Command.map((result) => {
      if (!SecurityAccountsResult.is("Loaded")(result))
        return Message.SettledRead({ account: result })
      const hasCredential = result.accounts.some(
        ({ providerId }) => providerId === "credential"
      )
      const email =
        result.email && Redacted.value(result.email) ? result.email : null
      return Message.SettledRead({
        account: hasCredential
          ? Account.Credential()
          : Account.Social({ email })
      })
    })
  )

type Model = typeof Def.model.Type

const passwordField = Def.fragment((h, name: PasswordField, model: Model) => {
  const { label, placeholder } = fieldCopy[name]
  const { minLength, maxLength } = policyFor(h.props)
  const current = name === "currentPassword"
  const loading = Account.is("Loading")(model.account)
  const disabled = Operation.is("Changing")(model.operation)
  const issue = model.issues[name]
  const visible = model.visible[name]
  const id = h.id(name)
  const errorId = h.id("error", name)
  const toggleLabel = visible ? authCopy.hidePassword : authCopy.showPassword

  return h.div.class("grid gap-2").children(
    h.label
      .attr("for", loading ? undefined : id)
      .class("text-sm leading-snug font-medium")
      .children(label),
    loading
      ? h.div
          .attr("aria-hidden", "true")
          .class("h-8 animate-pulse rounded-md bg-muted")
      : h.div
          .attr("data-slot", "input-group")
          .class(
            "relative flex h-8 w-full min-w-0 items-center rounded-lg border border-input transition-colors dark:bg-input/30 has-[input:disabled]:opacity-50 has-[input:focus-visible]:border-ring has-[input:focus-visible]:ring-3 has-[input:focus-visible]:ring-ring/50 has-[input[aria-invalid=true]]:border-destructive has-[input[aria-invalid=true]]:ring-3 has-[input[aria-invalid=true]]:ring-destructive/20"
          )
          .children(
            h.input
              .attrs({
                id,
                name,
                placeholder,
                type: visible ? "text" : "password",
                autocomplete: current ? "current-password" : "new-password",
                "data-slot": "input-group-control",
                spellcheck: "false",
                autocorrect: "off",
                autocapitalize: "none",
                required: "",
                disabled: disabled ? "" : undefined,
                minlength: current ? undefined : String(minLength),
                maxlength: current ? undefined : String(maxLength),
                "aria-invalid": issue ? "true" : "false",
                "aria-describedby": issue ? errorId : undefined
              })
              .class(
                "block h-8 w-full min-w-0 flex-1 rounded-none border-0 bg-transparent py-1 pr-1.5 pl-2.5 text-base font-normal shadow-none outline-none placeholder:text-muted-foreground md:text-sm"
              ),
            Button(h, {
              class:
                "mr-[0.2rem] size-6 text-muted-foreground focus-visible:outline-1 focus-visible:outline-ring",
              variant: "ghost",
              size: "icon-sm",
              props: { type: "button", disabled },
              onPress: Message.ToggledVisibility({ field: name })
            })
              .attrs({
                "aria-label": `${toggleLabel}: ${label}`,
                "aria-pressed": visible ? "true" : "false",
                "aria-controls": id,
                title: toggleLabel
              })
              .children(icon(h, visible ? "eyeOff" : "eye"))
          ),
    issue &&
      h.p
        .attrs({ id: errorId, role: "alert" })
        .class("text-xs text-destructive")
        .children(issue),
    !loading &&
      name === "newPassword" &&
      h.props.strengthMeter !== false &&
      renderPasswordStrengthMeter(h, authCopy, minLength)
  )
})

const credentials = Def.fragment((h, model: Model) => {
  const loading = Account.is("Loading")(model.account)
  const pending = Operation.is("Changing")(model.operation)
  const policy = policyFor(h.props)
  const form = h.form.key(`password:${model.revision}`).attrs({
    "aria-label": settingsCopy.changePassword,
    "aria-busy": loading || pending ? "true" : "false",
    method: "post",
    novalidate: ""
  })
  const observed = loading
    ? form
    : form.onMount(
        ObservePasswordValidation({ policy }).pipe(
          Mount.map((event) => Message.EditedPassword(event))
        )
      )
  return observed
    .on(
      "submit",
      ({ fields }) => {
        const issues = passwordIssues(fields, policy)
        if (
          issues.currentPassword ||
          issues.newPassword ||
          issues.confirmPassword
        )
          return Message.RejectedSubmission({ issues })
        return Message.SubmittedPassword({
          currentPassword: Redacted.make(fields["currentPassword"] ?? ""),
          newPassword: Redacted.make(fields["newPassword"] ?? "")
        })
      },
      { preventDefault: "always" }
    )
    .children(
      card(h)
        .class(h.props.className)
        .children(
          cardContent(h)
            .class("grid gap-6")
            .children(
              passwordField(h, "currentPassword", model),
              passwordField(h, "newPassword", model),
              policy.confirmPassword &&
                passwordField(h, "confirmPassword", model)
            ),
          cardFooter(h).children(
            Button(h, {
              size: "sm",
              class:
                "bg-clip-padding rounded-[min(var(--radius-md),12px)] text-[0.8rem] leading-[1.42857] focus-visible:ring-3 focus-visible:ring-ring/50",
              props: { type: "submit", disabled: loading || pending }
            })
              .attr("data-loading", pending ? "" : undefined)
              .children(settingsCopy.updatePassword)
          )
        )
    )
})

const resetSent = Def.fragment((h, address: string) => {
  const provider = getEmailProviderLink(address)
  const loginUrl = provider?.loginUrl
  const login =
    loginUrl && URL.canParse(loginUrl) ? new URL(loginUrl) : undefined
  return h.div.class("flex flex-col items-start gap-3 sm:items-end").children(
    h.p
      .attr("role", "status")
      .children(authCopy.resetLinkSentTo.replace("{{email}}", address)),
    provider &&
      login?.protocol === "https:" &&
      !login.username &&
      !login.password &&
      h.a
        .attrs({
          href: login.href,
          target: "_blank",
          rel: "noopener noreferrer"
        })
        .class(buttonVariants({ size: "sm" }))
        .children(
          authCopy.openEmailProvider.replace(
            "{{provider}}",
            provider.companyProvider
          )
        )
  )
})

const setPassword = Def.fragment(
  (h, email: Redacted.Redacted | null, operation: typeof Operation.Type) =>
    card(h)
      .class(h.props.className)
      .children(
        cardContent(h)
          .class(
            "flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
          )
          .children(
            h.div
              .class("grid gap-0.5")
              .children(
                h.p
                  .class("text-sm font-medium")
                  .children(settingsCopy.setPassword),
                h.p
                  .class("text-xs text-muted-foreground")
                  .children(settingsCopy.setPasswordDescription)
              ),
            Operation.is("LinkSent")(operation) && email
              ? resetSent(h, Redacted.value(email))
              : Button(h, {
                  size: "sm",
                  loading: Operation.is("RequestingReset")(operation),
                  props: {
                    type: "button",
                    disabled: !email || !Operation.is("Ready")(operation)
                  },
                  onPress: Message.RequestedReset()
                }).children(
                  h.props.passwordReset === "otp"
                    ? emailOtpLocalization.sendCode
                    : authCopy.sendResetLink
                )
          )
      )
)

const content = Def.fragment((h, model: Model) =>
  Account.match(model.account, {
    Loading: () => credentials(h, model),
    Credential: () => credentials(h, model),
    Social: ({ email }) => setPassword(h, email, model.operation),
    ReauthenticationRequired: () =>
      card(h)
        .class(h.props.className)
        .children(
          cardContent(h).children(reauthenticate(h, h.props.reauthenticateHref))
        ),
    Unavailable: () =>
      card(h)
        .class(h.props.className)
        .children(
          cardContent(h)
            .class("grid justify-items-start gap-2")
            .children(
              feedback(h, "alert", "Could not load password settings."),
              retry(h, Message.RetriedRead())
            )
        )
  })
)

const init = Def.init(($) =>
  $.set({
    account: Account.Loading(),
    operation: Operation.Ready(),
    visible: hidden,
    issues: clearIssues,
    revision: 0,
    error: "",
    status: ""
  }).run(read())
)

const update = Def.update({
  SettledRead: ($, { account }) => $.evolve({ account }),

  EstablishedPassword: ($) =>
    Account.is("Social")($.model.account)
      ? $.evolve({
          account: Account.Loading(),
          status: settingsCopy.changePasswordSuccess
        })
          .run(read())
          .emit(ChangePasswordEvent.PasswordChanged())
      : $.model,

  RetriedRead: ($) =>
    Account.is("Unavailable")($.model.account)
      ? $.evolve({ account: Account.Loading() }).run(read())
      : $.model,

  ToggledVisibility: ($, { field }) => {
    if (
      !Account.is("Credential")($.model.account) ||
      !Operation.is("Ready")($.model.operation)
    )
      return $.model
    return $.evolve({
      visible: { ...$.model.visible, [field]: !$.model.visible[field] }
    })
  },

  EditedPassword: ($, { field, issues, hasConfirmation }) => {
    if (
      !Account.is("Credential")($.model.account) ||
      !Operation.is("Ready")($.model.operation)
    )
      return $.model
    const next = { ...$.model.issues, [field]: issues[field] }
    if (field === "newPassword" && (hasConfirmation || next.confirmPassword))
      next.confirmPassword = issues.confirmPassword
    return $.evolve({ issues: next, error: "", status: "" })
  },

  RejectedSubmission: ($, { issues }) =>
    Account.is("Credential")($.model.account) &&
    Operation.is("Ready")($.model.operation)
      ? $.evolve({ issues, error: "", status: "" })
      : $.model,

  SubmittedPassword: ($, { currentPassword, newPassword }) => {
    if (
      !Account.is("Credential")($.model.account) ||
      !Operation.is("Ready")($.model.operation)
    )
      return $.model
    return $.evolve({
      operation: Operation.Changing(),
      issues: clearIssues,
      visible: hidden,
      error: "",
      status: ""
    }).run(
      ChangeSecurityPassword.make({
        currentPassword,
        newPassword,
        revokeOtherSessions: true
      }).pipe(Command.map((outcome) => Message.SettledChange({ outcome })))
    )
  },

  RequestedReset: ($) => {
    if (
      !Account.is("Social")($.model.account) ||
      !$.model.account.email ||
      !Operation.is("Ready")($.model.operation)
    )
      return $.model
    return $.evolve({ operation: Operation.RequestingReset(), error: "" }).run(
      RequestSecurityPasswordReset.make({
        method: $.props.passwordReset ?? "link"
      }).pipe(Command.map((outcome) => Message.SettledReset({ outcome })))
    )
  },

  SettledChange: ($, { outcome }) => {
    if (!Operation.is("Changing")($.model.operation)) return $.model
    return Match.value(outcome).pipe(
      Match.when("confirmed", () =>
        $.evolve({
          operation: Operation.Ready(),
          status: settingsCopy.changePasswordSuccess,
          revision: $.model.revision + 1
        }).emit(ChangePasswordEvent.PasswordChanged())
      ),

      Match.when("compromised", () =>
        $.evolve({
          operation: Operation.Ready(),
          issues: { ...clearIssues, newPassword: authCopy.passwordCompromised }
        })
      ),

      Match.when("unconfirmed", () =>
        $.evolve({
          operation: Operation.Ready(),
          error: "Could not change the password. Try again."
        })
      ),

      Match.when("reauthentication-required", () =>
        $.evolve({
          operation: Operation.Ready(),
          account: Account.ReauthenticationRequired()
        })
      ),
      Match.exhaustive
    )
  },

  SettledReset: ($, { outcome }) => {
    const { account, operation } = $.model
    if (
      !Account.is("Social")(account) ||
      !account.email ||
      !Operation.is("RequestingReset")(operation)
    )
      return $.model
    if (outcome === "reauthentication-required")
      return $.evolve({
        operation: Operation.Ready(),
        account: Account.ReauthenticationRequired()
      })
    if (outcome === "unconfirmed")
      return $.evolve({
        operation: Operation.Ready(),
        error: "Could not send password reset instructions. Try again."
      })
    return $.props.passwordReset === "otp"
      ? $.evolve({ operation: Operation.CodeSent() }).emit(
          ChangePasswordEvent.PasswordResetCodeSent({ email: account.email })
        )
      : $.evolve({ operation: Operation.LinkSent() })
  }
})

export function makeChangePassword<R = never>(
  setup?: (
    h: Html.H<typeof Message.Type>,
    props: ChangePasswordProps,
    established: typeof Message.EstablishedPassword
  ) => View.Input<typeof Message.Type, R>
) {
  const view = Def.view((h, model) =>
    h.div.children(
      heading(h, settingsCopy.changePassword),
      setup && Account.is("Social")(model.account) && model.account.email
        ? setup(h, h.props, Message.EstablishedPassword)
        : content(h, model),
      model.error && feedback(h, "alert", model.error),
      model.status && feedback(h, "status", model.status)
    )
  )

  return Def.make({ init, update, view })
}
export const ChangePassword = makeChangePassword()
