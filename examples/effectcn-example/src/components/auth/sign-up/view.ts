import type { CaptchaBinding } from "@better-auth-ui/effect-ui"
import { AnonymousButton, GuestMessage } from "../anonymous/anonymous-button"
import { usernameFields, type UsernameFieldOptions } from "../username-field"
import type { AdditionalField } from "@better-auth-ui/core"
import { usernameLocalization } from "@better-auth-ui/core/plugins/username"
import { Field } from "effect/ui/kit"
import { Array, Option, Redacted } from "effect"
import { Button, buttonVariants } from "#ui/button"
import { card, cardContent, cardHeader, cardTitle } from "../../ui/card"
import {
  FieldError as renderFieldIssue,
  FieldLabel,
  FieldRoot
} from "#ui/field"
import { InputGroup } from "#ui/input"
import {
  type PasswordStrengthCopy,
  renderPasswordStrengthMeter
} from "../password-strength-meter"
import {
  copy,
  Phase,
  minPasswordLength,
  signUpUnconfirmedCopy,
  SignUpMessage,
  EmailSignUpMessage,
  ConfiguredSignUpMessage,
  type Definition,
  type Props,
  type Model,
  type FormFields,
  type ConfiguredFields,
  type Submitted,
  type EmailSubmission,
  type ConfiguredSubmission
} from "./definition"
import { readEmailFields } from "./commands"

const controls = [
  ["name", copy.name, copy.namePlaceholder, "text"],
  ["email", copy.email, copy.emailPlaceholder, "email"],
  ["username", "Username", "username", "text", "3", "30"],
  [
    "password",
    copy.password,
    copy.passwordPlaceholder,
    "password",
    globalThis.String(minPasswordLength)
  ]
] as const

export const registrationView = <
  Fields extends EmailSubmission,
  Outcome,
  Event
>(
  def: Definition<Fields, Outcome, Event>,
  {
    meterCopy,
    guestLabel,
    magicEntry,
    captcha,
    formControls,
    usernameOptions,
    submitted,
    additionalFields = []
  }: {
    readonly meterCopy: PasswordStrengthCopy | undefined
    readonly guestLabel?: string | undefined
    readonly magicEntry?: Props["magicEntry"]
    readonly captcha?: CaptchaBinding | undefined
    readonly formControls: readonly (typeof controls)[number][]
    readonly usernameOptions?: typeof UsernameFieldOptions.Type | undefined
    readonly submitted: (
      fields: FormFields,
      options?: typeof UsernameFieldOptions.Type
    ) => Submitted<Fields>
    readonly additionalFields?: ConfiguredFields
  }
) => {
  const additionalField = def.fragment(
    (
      h,
      {
        spec,
        disabled
      }: {
        readonly spec: AdditionalField
        readonly disabled: boolean
      }
    ) => {
      const checkbox = spec.type === "boolean"
      const defaultText =
        typeof spec.defaultValue === "string" ? spec.defaultValue : undefined
      return Field(h, {
        key: spec.name,
        props: { disabled },
        view: (field) => {
          const label = FieldLabel(h, field)
            .attr("data-slot", "field-label")
            .attr("class", nova.label)
            .children(spec.label)
          // Seed the native attributes, not live DOM properties: edits and
          // checkbox changes stay in the form through component re-renders.
          const control = field
            .control(h.input)
            .attrs({
              name: spec.name,
              type: checkbox ? "checkbox" : "text",
              required: spec.required ? "" : undefined,
              placeholder: checkbox ? undefined : spec.placeholder,
              checked: checkbox && spec.defaultValue === true ? "" : undefined,
              value: checkbox ? "on" : defaultText,
              "data-slot": checkbox ? "checkbox" : "input"
            })
            .class(checkbox ? "size-4 shrink-0 accent-primary" : nova.input)
          return FieldRoot(h, field)
            .attrs({
              "data-slot": "field",
              "data-orientation": checkbox ? "horizontal" : "vertical",
              role: "group"
            })
            .attr("class", checkbox ? nova.checkboxField : nova.field)
            .children(...(checkbox ? [control, label] : [label, control]))
        }
      })
    }
  )

  const passwordEye = def.fragment((h, visible: boolean) =>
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

  const githubIcon = def.fragment((h) =>
    h.svg.attrs({ viewBox: "0 0 24 24", "aria-hidden": "true" }).children(
      h.path.attrs({
        fill: "currentColor",
        d: "M12 .297c-6.63 0-12 5.373-12 12c0 5.303 3.438 9.8 8.205 11.385c.6.113.82-.258.82-.577c0-.285-.01-1.04-.015-2.04c-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729c1.205.084 1.838 1.236 1.838 1.236c1.07 1.835 2.809 1.305 3.495.998c.108-.776.417-1.305.76-1.605c-2.665-.3-5.466-1.332-5.466-5.93c0-1.31.465-2.38 1.235-3.22c-.135-.303-.54-1.523.105-3.176c0 0 1.005-.322 3.3 1.23c.96-.267 1.98-.399 3-.405c1.02.006 2.04.138 3 .405c2.28-1.552 3.285-1.23 3.285-1.23c.645 1.653.24 2.873.12 3.176c.765.84 1.23 1.91 1.23 3.22c0 4.61-2.805 5.625-5.475 5.92c.42.36.81 1.096.81 2.22c0 1.606-.015 2.896-.015 3.286c0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"
      })
    )
  )

  const exampleIcon = def.fragment((h) =>
    h.svg.attrs({
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true"
    })
  )
  const exampleMethods = def.fragment(
    (h) =>
      [
        [
          "Magic Link",
          exampleIcon(h).children(
            h.path.attr("d", "m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7"),
            h.rect.attrs({ x: "2", y: "4", width: "20", height: "16", rx: "2" })
          )
        ],
        [
          "Email Code",
          exampleIcon(h).children(
            h.path.attr(
              "d",
              "M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"
            ),
            h.circle.attrs({
              cx: "16.5",
              cy: "7.5",
              r: ".5",
              fill: "currentColor"
            })
          )
        ]
      ] as const
  )

  // Fixture previews show these methods without wiring them to auth.
  const placeholder = def.fragment(
    (h, provider: string, icon: ReturnType<typeof githubIcon>) =>
      h.button
        .attrs({
          type: "button",
          ...(provider === "GitHub" && h.props.githubEnabled
            ? { "data-example-github": "true" }
            : { disabled: "", "aria-disabled": "true", tabindex: "-1" }),
          "data-slot": "button",
          "data-variant": "outline",
          "data-size": "default"
        })
        .class(
          "inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-background bg-clip-padding px-2.5 text-sm font-medium whitespace-nowrap dark:border-input dark:bg-input/30 [&_svg]:size-4 [&_svg]:shrink-0"
        )
        .children(icon, copy.continueWith.replace("{{provider}}", provider))
  )

  const methodLink = def.fragment(
    (
      h,
      {
        href,
        label,
        icon,
        disabled
      }: {
        readonly href: string
        readonly label: string
        readonly icon?: ReturnType<typeof githubIcon> | undefined
        readonly disabled: boolean
      }
    ) =>
      h.a
        .attrs({
          href: disabled ? undefined : href,
          role: "link",
          "aria-disabled": disabled ? "true" : undefined,
          "data-slot": "button",
          "data-variant": "outline"
        })
        .class(
          buttonVariants({
            variant: "outline",
            class:
              "h-8 w-full gap-1.5 rounded-lg border-border bg-clip-padding px-2.5 text-sm leading-5 shadow-none hover:bg-muted dark:border-input dark:bg-input/30 [&_svg]:size-4"
          })
        )
        .children(icon, label)
  )

  const submitActions = def.fragment(
    (
      h,
      {
        disabled,
        pending,
        guest
      }: {
        readonly disabled: boolean
        readonly pending: boolean
        readonly guest: Model["guest"]
      }
    ) => {
      const submit = Button(h, { props: { type: "submit", disabled } })
        .attrs({
          "data-slot": "button",
          "data-variant": "default",
          "data-size": "default",
          "aria-busy": pending ? "true" : undefined
        })
        .attr("class", nova.submit)
        .children(copy.signUp)

      const label = h.props.guestLabel ?? guestLabel
      const visitor =
        label !== undefined &&
        AnonymousButton(h, {
          label,
          disabled,
          pending: guest === "pending",
          failed: guest === "failed",
          onPress: GuestMessage.RequestedGuestEntry()
        })
      const magic = h.props.magicEntry ?? magicEntry
      const code = h.props.emailCodeEntry
      if (!h.props.exampleLayout && !magic && !code && !visitor) return submit
      const methods = Array.map(exampleMethods(h), ([provider, icon]) => {
        const entry = provider === "Magic Link" ? magic : code
        if (entry) {
          return methodLink(h, { ...entry, icon, disabled })
        }
        return h.props.exampleLayout && placeholder(h, provider, icon)
      })
      return h.div.class("grid gap-3").children(submit, visitor, ...methods)
    }
  )

  const providerSection = def.fragment((h) =>
    h.div
      .class("mt-6 flex flex-col gap-6")
      .children(
        h.div
          .attr("data-slot", "field-separator")
          .class("relative -my-2 flex h-5 items-center text-xs")
          .children(
            h.div
              .attr("aria-hidden", "true")
              .class("absolute inset-x-0 top-1/2 h-px bg-border"),
            h.span
              .attr("data-slot", "field-separator-content")
              .class("relative mx-auto bg-card px-2 text-muted-foreground")
              .children(copy.or)
          ),
        placeholder(h, "GitHub", githubIcon(h))
      )
  )

  const signInFooter = def.fragment(
    (
      h,
      {
        signInHref,
        pending
      }: {
        readonly signInHref: string | null
        readonly pending: boolean
      }
    ) =>
      h.div.class("mt-4 flex w-full flex-col items-center gap-3").children(
        h.p
          .attr("data-slot", "field-description")
          .class(nova.footer)
          .children(
            copy.alreadyHaveAnAccount,
            " ",
            signInHref === null || pending
              ? h.span.class(nova.footerLabel).children(copy.signIn)
              : h.a
                  .attr("href", signInHref)
                  .class(nova.footerLabel, "hover:text-primary")
                  .children(copy.signIn)
          )
      )
  )

  const registrationField = def.fragment(
    (
      h,
      {
        spec,
        disabled,
        visible,
        passwordIssue
      }: {
        readonly spec: (typeof controls)[number]
        readonly disabled: boolean
        readonly visible: boolean
        readonly passwordIssue: string | undefined
      }
    ) => {
      const [name, label, hint, type, minlength, maxlength] = spec
      const isPassword = name === "password"
      const issue = isPassword ? passwordIssue : undefined
      const toggleLabel = visible ? copy.hidePassword : copy.showPassword

      return Field(h, {
        key: name,
        props: { disabled, invalid: globalThis.Boolean(issue) },
        view: (field) => {
          const control = field
            .control(h.input)
            .attrs({
              name,
              type: isPassword && visible ? "text" : type,
              placeholder: hint,
              minlength,
              maxlength,
              required: "",
              autocomplete: isPassword ? "new-password" : name,
              spellcheck: isPassword ? "false" : undefined,
              autocorrect: isPassword ? "off" : undefined,
              autocapitalize: isPassword ? "none" : undefined,
              "data-slot": isPassword ? "input-group-control" : "input"
            })
            .class(isPassword ? nova.password : nova.input)
          return FieldRoot(h, field)
            .attrs({
              "data-slot": "field",
              "data-orientation": "vertical",
              role: "group"
            })
            .attr("class", nova.field)
            .children(
              FieldLabel(h, field)
                .attr("data-slot", "field-label")
                .attr("class", nova.label)
                .children(label),
              isPassword
                ? InputGroup(h)
                    .attrs({
                      "data-slot": "input-group",
                      role: "group"
                    })
                    .attr("class", nova.inputGroup)
                    .children(
                      control.on("input", () => SignUpMessage.EditedPassword()),
                      h.div
                        .attrs({
                          "data-slot": "input-group-addon",
                          "data-align": "inline-end",
                          role: "group"
                        })
                        .class(nova.addon)
                        .children(
                          Button(h, {
                            props: { type: "button", disabled },
                            onPress: SignUpMessage.ToggledPassword()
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
                    )
                : control,
              isPassword &&
                meterCopy &&
                renderPasswordStrengthMeter(h, meterCopy, minPasswordLength),
              issue &&
                renderFieldIssue(h, field)
                  ?.attrs({ role: "alert", "data-slot": "field-error" })
                  .children(issue)
            )
        }
      })
    }
  )

  const credentials = def.fragment((h, { phase, guest }: Model) => {
    const disabled =
      !Phase.is("Editing")(phase) ||
      guest === "pending" ||
      guest === "confirmed"
    const visible = Phase.is("Editing")(phase) && phase.visible
    const maybePasswordIssue = Phase.is("Editing")(phase)
      ? phase.maybePasswordIssue
      : Option.none()
    const passwordIssue = Option.getOrUndefined(maybePasswordIssue)
    const fieldsAbove = Array.filter(
      additionalFields,
      (field) => field.signUp === "above"
    )
    const fieldsBelow = Array.filter(
      additionalFields,
      (field) => field.signUp !== "above"
    )
    const options = h.props.usernameOptions ?? usernameOptions
    const hint = options?.localization?.usernamePlaceholder
    const useExampleHint =
      h.props.exampleLayout &&
      (hint === undefined || hint === usernameLocalization.usernamePlaceholder)
    const field = (spec: (typeof controls)[number]) =>
      spec[0] === "username" && options
        ? usernameFields(
            h,
            useExampleHint
              ? {
                  ...options,
                  localization: {
                    ...options.localization,
                    usernamePlaceholder: "username"
                  }
                }
              : options,
            { disabled, inputClass: `${nova.input} font-normal` }
          )
        : registrationField(h, { spec, disabled, visible, passwordIssue })
    const extra = (spec: AdditionalField) =>
      additionalField(h, { spec, disabled })

    return (
      h.form
        .attrs({
          "aria-label": copy.signUp,
          method: "post",
          "data-slot": "field-group"
        })
        .class(nova.group)
        // Form values stay in the DOM until submit. Redact before dispatch.
        .on("submit", ({ fields }) => submitted(fields, options), {
          preventDefault: "always"
        })
        .children(
          ...Array.flatMap(formControls, (spec) =>
            spec[0] === "password"
              ? [
                  ...Array.map(fieldsAbove, extra),
                  field(spec),
                  ...Array.map(fieldsBelow, extra)
                ]
              : [field(spec)]
          ),
          Phase.is("Editing")(phase) &&
            (phase.failed || phase.promptError) &&
            h.p
              .attr("role", "alert")
              .class("text-sm text-destructive")
              .children(
                phase.promptError
                  ? Redacted.value(phase.promptError)
                  : signUpUnconfirmedCopy
              ),
          captcha &&
            h.div.attr("data-slot", "captcha").onMount(captcha.widget()),
          submitActions(h, {
            disabled,
            guest,
            pending: Phase.is("Pending")(phase)
          })
        )
    )
  })

  return def.view((h, model) => {
    const { exampleLayout, signInHref } = h.props
    return card(h, { className: "w-full max-w-sm" }).children(
      cardHeader(h).children(cardTitle(h).children(copy.signUp)),
      cardContent(h).children(
        credentials(h, model),
        exampleLayout && h.props.githubEnabled !== false && providerSection(h),
        signInHref !== undefined &&
          signInFooter(h, {
            signInHref,
            pending: Phase.is("Pending")(model.phase)
          })
      )
    )
  })
}

const emailControls = Array.filter(controls, ([name]) => name !== "username")

export const emailView = <Outcome, Event>(
  def: Definition<EmailSubmission, Outcome, Event>,
  { meterCopy, additionalFields, guestLabel, magicEntry, captcha }: ViewOptions
) =>
  registrationView(def, {
    captcha,
    meterCopy,
    guestLabel,
    magicEntry,
    formControls: emailControls,
    submitted: (fields) =>
      EmailSignUpMessage.Submitted(readEmailFields(fields, additionalFields)),
    additionalFields
  })

export const usernameView = <Outcome, Event>(
  def: Definition<ConfiguredSubmission, Outcome, Event>,
  {
    meterCopy,
    additionalFields,
    usernameOptions,
    guestLabel,
    magicEntry,
    captcha
  }: ViewOptions
) =>
  registrationView(def, {
    captcha,
    meterCopy,
    usernameOptions,
    guestLabel,
    magicEntry,
    formControls: controls,
    submitted: (fields, options) =>
      ConfiguredSignUpMessage.Submitted({
        ...readEmailFields(fields, additionalFields),
        ...(options?.displayUsername &&
          fields["displayUsername"] && {
            displayUsername: Redacted.make(fields["displayUsername"])
          }),
        username: Redacted.make(fields["username"] ?? "")
      }),
    additionalFields
  })

export type ViewOptions = {
  readonly captcha?: CaptchaBinding | undefined
  readonly magicEntry?: Props["magicEntry"]
  readonly guestLabel?: string | undefined
  readonly usernameOptions?: typeof UsernameFieldOptions.Type | undefined
  readonly meterCopy: PasswordStrengthCopy | undefined
  readonly additionalFields: ConfiguredFields
}

// Match the existing installed Nova Sign In primitives.
const nova = {
  group:
    "group/field-group @container/field-group flex w-full flex-col gap-5 [&_label.grid]:leading-snug [&_[role=status]:empty]:hidden data-[slot=checkbox-group]:gap-3 *:data-[slot=field-group]:gap-4",
  field:
    "group/field flex w-full gap-2 data-[invalid=true]:text-destructive flex-col *:w-full [&>.sr-only]:w-auto",
  checkboxField: "group/field flex items-center gap-2",
  label:
    "items-center text-sm font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50 group/field-label peer/field-label flex w-fit gap-2 leading-snug group-data-[disabled=true]/field:opacity-50 has-data-checked:border-primary/30 has-data-checked:bg-primary/5 has-[>[data-slot=field]]:rounded-lg has-[>[data-slot=field]]:border *:data-[slot=field]:p-2.5 dark:has-data-checked:border-primary/20 dark:has-data-checked:bg-primary/10 has-[>[data-slot=field]]:w-full has-[>[data-slot=field]]:flex-col",
  input:
    "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
  password:
    "h-8 w-full min-w-0 border-input px-2.5 py-1 text-base transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 md:text-sm dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 flex-1 rounded-none border-0 bg-transparent shadow-none ring-0 focus-visible:ring-0 disabled:bg-transparent aria-invalid:ring-0 dark:bg-transparent dark:disabled:bg-transparent",
  inputGroup:
    "group/input-group relative flex h-8 w-full min-w-0 items-center rounded-lg border border-input transition-colors outline-none in-data-[slot=combobox-content]:focus-within:border-inherit in-data-[slot=combobox-content]:focus-within:ring-0 has-disabled:bg-input/50 has-disabled:opacity-50 has-[[data-slot=input-group-control]:focus-visible]:border-ring has-[[data-slot=input-group-control]:focus-visible]:ring-3 has-[[data-slot=input-group-control]:focus-visible]:ring-ring/50 has-[[data-slot][aria-invalid=true]]:border-destructive has-[[data-slot][aria-invalid=true]]:ring-3 has-[[data-slot][aria-invalid=true]]:ring-destructive/20 has-[>[data-align=block-end]]:h-auto has-[>[data-align=block-end]]:flex-col has-[>[data-align=block-start]]:h-auto has-[>[data-align=block-start]]:flex-col has-[>textarea]:h-auto dark:bg-input/30 dark:has-disabled:bg-input/80 dark:has-[[data-slot][aria-invalid=true]]:ring-destructive/40 has-[>[data-align=block-end]]:[&>input]:pt-3 has-[>[data-align=block-start]]:[&>input]:pb-3 has-[>[data-align=inline-end]]:[&>input]:pr-1.5 has-[>[data-align=inline-start]]:[&>input]:pl-1.5",
  addon:
    "flex h-auto cursor-text items-center justify-center gap-2 py-1.5 text-sm font-medium text-muted-foreground select-none group-data-[disabled=true]/input-group:opacity-50 [&>kbd]:rounded-[calc(var(--radius)-5px)] [&>svg:not([class*='size-'])]:size-4 order-last pr-2 has-[>button]:mr-[-0.3rem] has-[>kbd]:mr-[-0.15rem]",
  toggle:
    "group/button shrink-0 justify-center border border-transparent bg-clip-padding font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 flex items-center gap-2 text-sm shadow-none size-6 rounded-[calc(var(--radius)-3px)] p-0 has-[>svg]:p-0",
  footer:
    "text-center text-sm leading-normal font-normal text-muted-foreground",
  footerLabel: "underline underline-offset-4",
  submit:
    "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 bg-primary text-primary-foreground [a]:hover:bg-primary/80 h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 relative overflow-visible"
}
