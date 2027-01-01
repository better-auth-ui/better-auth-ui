import { LastUsedBadge } from "../last-used-badge"
import { AnonymousButton, GuestMessage } from "../anonymous/anonymous-button"
import { localization, withPasskeyAutoFill } from "@better-auth-ui/effect-ui"
import { Option, Redacted } from "effect"
import { Checkbox, Field } from "effect/ui/kit"
import { Button } from "#ui/button"
import { CheckboxIndicator, CheckboxLabel, CheckboxRoot } from "#ui/checkbox"
import {
  FieldError as renderFieldIssue,
  FieldLabel,
  FieldRoot
} from "#ui/field"
import { InputGroup } from "#ui/input"
import {
  checkIdentifier,
  checkPassword,
  type SignInCopy,
  type Failure,
  passwordInput,
  Phase,
  SignInDefinition,
  SignInMessage,
  type SignInModel,
  type SignInPresentation,
  type UsernameCopy
} from "./definition"
import { exampleMethodButtons, phoneEntry } from "./methods"
import { checkboxClass, errorClass, nova } from "./styles"

const passwordEye = SignInDefinition.fragment((h, visible: boolean) =>
  visible
    ? h.svg
        .attrs({
          width: "24",
          height: "24",
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          "stroke-width": "2",
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
          "aria-hidden": "true"
        })
        .class("lucide lucide-eye-off")
        .children(
          h.path.attrs({
            d: "M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"
          }),
          h.path.attrs({ d: "M14.084 14.158a3 3 0 0 1-4.242-4.242" }),
          h.path.attrs({
            d: "M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"
          }),
          h.path.attrs({ d: "m2 2 20 20" })
        )
    : h.svg
        .attrs({
          width: "24",
          height: "24",
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          "stroke-width": "2",
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
          "aria-hidden": "true"
        })
        .class("lucide lucide-eye")
        .children(
          h.path.attrs({
            d: "M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"
          }),
          h.circle.attrs({ cx: "12", cy: "12", r: "3" })
        )
)

const identifierField = SignInDefinition.fragment(
  (
    h,
    copy: SignInCopy,
    {
      disabled,
      emailError,
      autoFill,
      usernameCopy
    }: {
      readonly disabled: boolean
      readonly autoFill: boolean
      readonly emailError: string | undefined
      readonly usernameCopy?: UsernameCopy | undefined
    }
  ) => {
    const identifierName = usernameCopy ? "identifier" : "email"

    return Field(h, {
      key: "email",
      props: { disabled, invalid: emailError !== undefined },
      view: (field) =>
        FieldRoot(h, field)
          .forward((root) =>
            root.attrs({
              "data-slot": "field",
              "data-orientation": "vertical",
              "data-invalid": emailError ? "true" : undefined,
              role: "group"
            })
          )
          .attr("class", nova.field)
          .children(
            FieldLabel(h, field)
              .attr("data-slot", "field-label")
              .attr("class", nova.label)
              .children(usernameCopy?.username ?? copy.email),
            h.div.class("relative").children(
              field
                .control(h.input)
                .attrs({
                  "data-slot": "input",
                  name: identifierName,
                  type: usernameCopy ? "text" : "email",
                  autocomplete: withPasskeyAutoFill(
                    usernameCopy ? "username" : "email",
                    autoFill
                  ),
                  placeholder:
                    usernameCopy?.usernameOrEmailPlaceholder ??
                    copy.emailPlaceholder,
                  required: ""
                })
                .class(nova.email)
                .on("input", ({ value }) =>
                  SignInMessage.EditedEmail({
                    issue: checkIdentifier(
                      value,
                      usernameCopy !== undefined,
                      copy
                    )
                  })
                ),
              LastUsedBadge(h, {
                props: {
                  method: usernameCopy ? ["email", "username"] : "email",
                  floating: true
                }
              })
            ),
            emailError &&
              renderFieldIssue(h, field)
                ?.attrs({
                  role: "alert",
                  "data-slot": "field-error"
                })
                .attr("class", errorClass)
                .children(emailError)
          )
    })
  }
)

const passwordField = SignInDefinition.fragment(
  (
    h,
    copy: SignInCopy,
    {
      disabled,
      passwordError,
      autoFill,
      visible
    }: {
      readonly disabled: boolean
      readonly autoFill: boolean
      readonly passwordError: string | undefined
      readonly visible: boolean
    }
  ) => {
    const toggleLabel = visible ? copy.hidePassword : copy.showPassword

    return Field(h, {
      key: "password",
      props: {
        disabled,
        invalid: passwordError !== undefined
      },
      view: (field) =>
        FieldRoot(h, field)
          .forward((root) =>
            root.attrs({
              "data-slot": "field",
              "data-orientation": "vertical",
              "data-invalid": passwordError ? "true" : undefined,
              role: "group"
            })
          )
          .attr("class", nova.field)
          .children(
            FieldLabel(h, field)
              .attr("data-slot", "field-label")
              .attr("class", nova.label)
              .children(copy.password),
            InputGroup(h)
              .attrs({
                "data-slot": "input-group",
                role: "group"
              })
              .attr("class", nova.inputGroup)
              .children(
                field
                  .control(h.input.ref(passwordInput))
                  .attrs({
                    "data-slot": "input-group-control",
                    name: "password",
                    type: visible ? "text" : "password",
                    autocomplete: withPasskeyAutoFill(
                      "current-password",
                      autoFill
                    ),
                    placeholder: copy.passwordPlaceholder,
                    required: ""
                  })
                  .class(nova.password)
                  .on("input", ({ value }) =>
                    SignInMessage.EditedPassword({
                      issue: checkPassword(value, copy)
                    })
                  ),
                h.div
                  .attrs({
                    "data-slot": "input-group-addon",
                    "data-align": "inline-end",
                    role: "group"
                  })
                  .class(nova.addon)
                  .on("click", SignInMessage.RequestedPasswordFocus())
                  .children(
                    Button(h, {
                      props: { disabled },
                      onPress: SignInMessage.ToggledPassword()
                    })
                      .attrs({
                        "data-slot": "button",
                        "data-variant": "ghost",
                        "data-size": "icon-xs",
                        "aria-label": toggleLabel,
                        title: toggleLabel
                      })
                      .attr("class", nova.toggle)
                      .children(passwordEye(h, visible))
                  )
              ),
            passwordError &&
              renderFieldIssue(h, field)
                ?.attrs({
                  role: "alert",
                  "data-slot": "field-error"
                })
                .attr("class", errorClass)
                .children(passwordError)
          )
    })
  }
)

const rememberMeField = SignInDefinition.fragment(
  (
    h,
    copy: SignInCopy,
    {
      remembered,
      disabled
    }: {
      readonly remembered: boolean
      readonly disabled: boolean
    }
  ) =>
    h.div
      .attr("data-slot", "field")
      .class(nova.field, "my-1")
      .children(
        h.div.class("flex items-center gap-3").children(
          Checkbox(h, {
            key: "remember-me",
            props: {
              checked: remembered,
              disabled,
              name: "rememberMe"
            },
            onEmit: {
              Toggled: ({ checked }) =>
                SignInMessage.ToggledRememberMe({ checked })
            },
            view: (checkbox) =>
              CheckboxRoot(h, checkbox)
                .attrs({
                  id: "sign-in-remember",
                  "data-slot": "checkbox"
                })
                .attr("class", checkboxClass)
                .children(
                  CheckboxIndicator(h, checkbox)
                    .attr("data-slot", "checkbox-indicator")
                    .attr(
                      "class",
                      "grid place-content-center text-current transition-none data-[unchecked]:hidden"
                    )
                    .children(
                      h.svg
                        .attrs({
                          viewBox: "0 0 24 24",
                          fill: "none",
                          stroke: "currentColor",
                          "stroke-width": "2",
                          "stroke-linecap": "round",
                          "stroke-linejoin": "round",
                          "aria-hidden": "true"
                        })
                        .class("size-3.5")
                        .children(h.path.attr("d", "M20 6 9 17l-5-5"))
                    )
                )
          }),
          CheckboxLabel(h)
            .attr("for", "sign-in-remember")
            .attr("class", "cursor-pointer text-sm font-normal")
            .children(copy.rememberMe)
        )
      )
)

const submitActions = SignInDefinition.fragment(
  (
    h,
    copy: SignInCopy,
    {
      error,
      passwordEnabled,
      disabled,
      pending,
      ethereum,
      passkey,
      guest,
      guestLabel,
      emailEntry,
      magicEntry,
      phoneLabel
    }: {
      readonly ethereum: SignInPresentation["ethereum"]
      readonly passkey: SignInPresentation["passkey"]
      readonly guest: SignInModel["guest"]
      readonly magicEntry?: SignInPresentation["magicEntry"]
      readonly emailEntry?: SignInPresentation["emailEntry"]
      readonly phoneLabel?: string | undefined
      readonly guestLabel?: string | undefined
      readonly passwordEnabled: boolean
      readonly error: string | undefined
      readonly disabled: boolean
      readonly pending: boolean
    }
  ) =>
    h.div.class("flex flex-col gap-3").children(
      error && h.div.attr("role", "alert").class(errorClass).children(error),
      passwordEnabled &&
        Button(h, { props: { type: "submit", disabled } })
          .attrs({
            "data-slot": "button",
            "data-variant": "default",
            "data-size": "default",
            "aria-busy": pending ? "true" : undefined
          })
          .attr("class", nova.submit)
          .children(
            pending &&
              h.svg
                .attrs({
                  viewBox: "0 0 24 24",
                  fill: "none",
                  stroke: "currentColor",
                  "stroke-width": "2",
                  "stroke-linecap": "round",
                  "stroke-linejoin": "round",
                  "aria-hidden": "true",
                  "data-icon": "inline-start"
                })
                .class("size-4 animate-spin")
                .children(h.path.attr("d", "M21 12a9 9 0 1 1-6.219-8.56")),
            copy.signIn
          ),
      guestLabel !== undefined &&
        AnonymousButton(h, {
          label: guestLabel,
          disabled,
          pending: guest === "pending",
          failed: guest === "failed",
          onPress: GuestMessage.RequestedGuestEntry()
        }),
      h.props.phoneNumberHref &&
        phoneLabel !== undefined &&
        phoneEntry(h, {
          href: h.props.phoneNumberHref,
          label: phoneLabel,
          disabled
        }),
      ...(h.props.exampleLayout || magicEntry || emailEntry
        ? exampleMethodButtons(h, {
            copy,
            emailEntry,
            magicEntry,
            disabled,
            exampleLayout: !!h.props.exampleLayout,
            hasPasskey: !!passkey
          })
        : []),
      ethereum?.Button(h, {
        props: { disabled },
        onEmit: { SignedIn: () => SignInMessage.ConfirmedEthereum() }
      }),
      passkey?.Button(h, {
        props: {
          ...(h.props.exampleLayout && {
            className: `${nova.provider} w-full shadow-none`
          }),
          autoFill: passkey.autoFill,
          label: passkey.label,
          error: passkey.error,
          disabled
        },
        onEmit: { SignedIn: () => SignInMessage.ConfirmedPasskey() }
      })
    )
)

export const credentials = SignInDefinition.fragment(
  (
    h,
    model: SignInModel,
    {
      localization: messages = localization,
      passwordEnabled = true,
      usernameCopy,
      captcha,
      ethereum,
      passkey,
      guestLabel,
      phoneLabel,
      emailEntry,
      magicEntry
    }: SignInPresentation
  ) => {
    if (Phase.is("Continuing")(model.phase)) {
      return h.p
        .attr("role", "status")
        .children("Continuing to two-factor authentication…")
    }

    const identifierName = usernameCopy ? "identifier" : "email"
    const copy = messages.auth
    const errors = {
      credentials: "Invalid email or password",
      usernameCredentials: "Invalid username or password",
      rateLimited: messages.errors.rateLimited,
      unavailable: messages.errors.generic
    } satisfies globalThis.Record<Failure, string>

    const editing = Phase.is("Editing")(model.phase)
    const disabled =
      !editing || model.guest === "pending" || model.guest === "confirmed"
    const pending = Phase.is("Pending")(model.phase)
    const emailError = editing
      ? Option.getOrUndefined(model.phase.maybeEmailError)
      : undefined
    const passwordError = editing
      ? Option.getOrUndefined(model.phase.maybePasswordError)
      : undefined
    const error = editing
      ? Option.getOrUndefined(model.phase.maybeError)
      : undefined

    const actions = submitActions(h, copy, {
      passwordEnabled,
      error:
        editing && model.phase.promptError
          ? Redacted.value(model.phase.promptError)
          : error && errors[error],
      disabled,
      pending,
      ethereum,
      passkey,
      guestLabel,
      phoneLabel,
      emailEntry,
      magicEntry,
      guest: model.guest
    })
    if (!passwordEnabled) return actions

    return h.form
      .attrs({ "aria-label": copy.signIn, method: "post" })
      .on(
        "submit",
        ({ fields }) =>
          SignInMessage.Submitted({
            email: Redacted.make(fields[identifierName] ?? ""),
            password: Redacted.make(fields["password"] ?? ""),
            rememberMe: fields["rememberMe"] === "on"
          }),
        { preventDefault: "always" }
      )
      .children(
        h.div
          .attr("data-slot", "field-group")
          .class(nova.group)
          .children(
            identifierField(h, copy, {
              disabled,
              emailError,
              usernameCopy,
              autoFill: passkey?.autoFill ?? false
            }),
            passwordField(h, copy, {
              disabled,
              passwordError,
              autoFill: passkey?.autoFill ?? false,
              visible: model.visible
            }),
            h.props.rememberMe &&
              rememberMeField(h, copy, {
                remembered: model.remembered,
                disabled
              }),
            captcha && h.div.attr("data-slot", "captcha").onMount(captcha),
            actions
          )
      )
  }
)
