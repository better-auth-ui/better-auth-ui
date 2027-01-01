import {
  AuthSettings,
  SignInEmail,
  SignUpEmail,
  SignUpEmailDetailed,
  SignUpWithEmail,
  SignUpWithEmailDetailed,
  localization,
  SignUpOutcome,
  SignUpEmailDetailedOutcome
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { MessageLog } from "effect/ui"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { Array, Effect, Layer, Match, Option, Redacted } from "effect"
import { expect, it } from "vitest"
import { authWithSignUpFromSettings } from "./components/auth/auth-with-sign-up"
import { ObservePasswordStrength } from "./components/auth/password-strength-meter"
import {
  RoutedSignUpEvent,
  RoutedUsernameSignUp,
  SignUp,
  SignUpEvent,
  signUpFromSettings,
  signUpWithEmailFromSettings
} from "./components/auth/sign-up"

const settings = AuthSettings.layer({
  authClient: createAuthClient({ baseURL: "http://127.0.0.1:9" }),
  emailAndPassword: { strengthMeter: false },
  additionalFields: [
    {
      name: "newsletter",
      type: "boolean",
      inputType: "checkbox",
      label: "Newsletter",
      signUp: true,
      defaultValue: true
    },
    {
      name: "department",
      type: "string",
      label: "Department",
      signUp: "above",
      defaultValue: "Operations",
      placeholder: "Your department",
      required: true
    },
    {
      name: "alias",
      type: "string",
      inputType: "input",
      label: "Public alias",
      signUp: "above",
      defaultValue: "Initial alias"
    },
    {
      name: "updates",
      type: "boolean",
      inputType: "checkbox",
      label: "Updates",
      signUp: "below"
    },
    { name: "profileOnly", type: "string", label: "Profile only" },
    {
      name: "locked",
      type: "string",
      label: "Read only",
      readOnly: true,
      signUp: true
    },
    {
      name: "switchField",
      type: "boolean",
      inputType: "switch",
      label: "Switch",
      signUp: true
    },
    { name: "role", type: "string", label: "Role", signUp: true }
  ]
})

const form = HtmlLocator.role("form", { name: "Sign Up" })
const submit = HtmlLocator.role("button", { name: "Sign Up" })
const department = HtmlLocator.label("Department", { exact: true })
const alias = HtmlLocator.label("Public alias", { exact: true })
const newsletter = HtmlLocator.role("checkbox", { name: "Newsletter" })
const updates = HtmlLocator.role("checkbox", { name: "Updates" })

const base = {
  name: "Synthetic name",
  email: "synthetic@example.test",
  password: "synthetic-password"
}
const username = "synthetic.user"
const enteredDepartment = "  Synthetic research  "

const submittedFields = {
  ...base,
  username,
  department: enteredDepartment,
  alias: "",
  updates: "on",
  profileOnly: "ignored",
  locked: "ignored",
  switchField: "on",
  role: "ignored",
  unknown: "ignored"
}

const expectedExtras = {
  department: enteredDepartment,
  alias: null,
  newsletter: false,
  updates: true
}

const submitEvent = {
  fields: submittedFields,
  entries: Object.entries(submittedFields)
}

it.each([
  { variant: "email", mode: "legacy" },
  { variant: "email", mode: "detailed" },
  { variant: "username", mode: "legacy" },
  { variant: "username", mode: "detailed" }
] as const)(
  "projects configured fields in the $variant $mode Sign Up form",
  ({ variant, mode }) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const layer =
            mode === "legacy"
              ? settings
              : Layer.mergeAll(
                  settings,
                  SignUpEmailDetailed.toLayer(() => Effect.never),
                  SignUpWithEmailDetailed.toLayer(() => Effect.never)
                )
          const binding =
            variant === "email"
              ? yield* signUpWithEmailFromSettings.pipe(Effect.provide(layer))
              : yield* signUpFromSettings.pipe(Effect.provide(layer))
          expect(binding.mode).toBe(mode)
          const scene = yield* Match.value(binding).pipe(
            Match.discriminatorsExhaustive("mode")({
              legacy: ({ component }) => HtmlScene.make(component, {}),
              detailed: ({ component }) => HtmlScene.make(component, {})
            })
          )

          scene.expect(department).toHaveAttributes({
            type: "text",
            placeholder: "Your department",
            required: ""
          })
          scene.expect(department).toHaveValue("Operations")
          scene.expect(alias).toHaveValue("Initial alias")
          scene.expect(newsletter).toBeChecked()
          scene.expect(updates).toBeChecked(false)
          expect(
            Array.map(
              scene.current.all(Locator.tag("input")),
              (node) => node.attrs?.["name"]
            )
          ).toStrictEqual([
            "name",
            "email",
            ...(variant === "username" ? ["username"] : []),
            "department",
            "alias",
            "password",
            "newsletter",
            "updates"
          ])
          scene.expectExact()

          const emailArgs = {
            name: Redacted.make(base.name),
            email: Redacted.make(base.email),
            password: Redacted.make(base.password),
            additionalFields: Redacted.make(expectedExtras)
          }
          const usernameArgs = {
            ...emailArgs,
            username: Redacted.make(username)
          }
          const makeCommand = {
            email: {
              legacy: () => SignUpWithEmail.make(emailArgs),
              detailed: () => SignUpWithEmailDetailed.make(emailArgs)
            },
            username: {
              legacy: () => SignUpEmail.make(usernameArgs),
              detailed: () => SignUpEmailDetailed.make(usernameArgs)
            }
          }
          const issued = makeCommand[variant][mode]()

          scene.fire(form, "submit", submitEvent).expectExact(issued)
          expect(scene.current.defaultPrevented).toBe(true)
          const args = scene.pending[0]?.command.args
          expect(args).toHaveProperty("additionalFields")
          const extras = (args as { additionalFields?: unknown })
            .additionalFields
          expect(
            Redacted.isRedacted(extras) && Redacted.value(extras)
          ).toStrictEqual(expectedExtras)
          expect(scene.current.emitted).toStrictEqual([])
          for (const control of [
            submit,
            department,
            alias,
            newsletter,
            updates
          ])
            scene.expect(control).toBeDisabled()
          scene
            .keepPending(issued)
            .fire(form, "submit", submitEvent)
            .expectExact(issued)
          expect(scene.current.emitted).toStrictEqual([])
          scene
            .resolve(issued, SignUpOutcome.cases.Accepted.make({}))
            .expectExact()
          scene.emitted(SignUpEvent.Accepted())
        })
      )
    )
)

it("keeps standalone Sign Up field-free even when the scope has additional field settings", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(SignUp, {})
        const {
          passwordStrength,
          passwordWeak,
          passwordFair,
          passwordGood,
          passwordStrong
        } = localization.auth
        scene.expectMount(
          Locator.attr("data-slot", "password-strength-meter"),
          ObservePasswordStrength({
            copy: {
              passwordStrength,
              passwordWeak,
              passwordFair,
              passwordGood,
              passwordStrong
            },
            minLength: 8
          })
        )
        for (const control of [department, alias, newsletter, updates])
          scene.expect(control).toBeAbsent()
        scene
          .fire(form, "submit", submitEvent)
          .expectExact(
            SignUpEmail.make({
              name: Redacted.make(base.name),
              email: Redacted.make(base.email),
              username: Redacted.make(username),
              password: Redacted.make(base.password)
            })
          )
          .resolve(SignUpEmail, SignUpOutcome.cases.Rejected.make({}))
          .expectExact()
        expect(scene.current.emitted).toStrictEqual([])
      }).pipe(Effect.provide(settings))
    )
  ))

it("keeps values out of the opt-in Auth model, events and encoded history", () => {
  const log = MessageLog.makeMemory()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const component = yield* authWithSignUpFromSettings
        const play = yield* HtmlPlay.make(component, { view: "sign-up" })
        yield* play.expect(department).toHaveValue("Operations")
        yield* play.fire(form, "submit", submitEvent)
        expect(play.root.emitted).toStrictEqual([{ _tag: "SignedIn" }])
        const updateEntries = Array.filter(
          log.entries(),
          (entry): entry is MessageLog.Update => {
            const { _tag: tag } = entry
            return tag === "Update"
          }
        )
        const maybeSent = Array.findFirst(updateEntries, ({ message }) => {
          if (
            typeof message !== "object" ||
            message === null ||
            !("_tag" in message)
          ) {
            return false
          }

          const { _tag: tag } = message
          return tag === "Submitted"
        })
        const sent = Option.getOrUndefined(maybeSent)

        expect(sent?.model).toStrictEqual({
          phase: { _tag: "Pending" }
        })
        expect(sent?.events).toStrictEqual([])

        const encoder = MessageLog.makeEncoder()
        const history = JSON.stringify(
          Array.map(updateEntries, (entry) => encoder.encode(entry))
        )
        expect(history).toContain('"additionalFields"')
        expect(history).not.toContain(enteredDepartment.trim())
      }).pipe(
        Effect.provideService(MessageLog.MessageLog, log),
        Effect.provide(
          Layer.mergeAll(
            settings,
            TestHost.layer(),
            SignInEmail.toLayer(() => Effect.die("Unexpected sign-in")),
            SignUpWithEmail.toLayer(({ additionalFields }) =>
              Effect.sync(() => {
                expect(
                  additionalFields && Redacted.value(additionalFields)
                ).toStrictEqual(expectedExtras)
                return SignUpOutcome.cases.Accepted.make({})
              })
            )
          )
        )
      )
    )
  )
})

it("keeps the example's routed registration field-free with the same lifecycle events", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(RoutedUsernameSignUp, {})
        const {
          passwordStrength,
          passwordWeak,
          passwordFair,
          passwordGood,
          passwordStrong
        } = localization.auth
        scene
          .expectMount(
            Locator.attr("data-slot", "password-strength-meter"),
            ObservePasswordStrength({
              copy: {
                passwordStrength,
                passwordWeak,
                passwordFair,
                passwordGood,
                passwordStrong
              },
              minLength: 8
            })
          )
          .expectExact()
        scene.expect(department).toBeAbsent()
        scene.expect(newsletter).toBeAbsent()
        scene
          .fire(form, "submit", submitEvent)
          .expectExact(
            SignUpEmailDetailed.make({
              name: Redacted.make(base.name),
              email: Redacted.make(base.email),
              username: Redacted.make(username),
              password: Redacted.make(base.password)
            })
          )
          .emitted(RoutedSignUpEvent.AttemptStarted())
        scene
          .keepPending(SignUpEmailDetailed)
          .fire(form, "submit", submitEvent)
          .expectExact(SignUpEmailDetailed)
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .resolve(
            SignUpEmailDetailed,
            SignUpEmailDetailedOutcome.cases.Unconfirmed.make({})
          )
          .expectExact()
          .emitted(RoutedSignUpEvent.Unconfirmed())
        scene.expect(submit).toBeDisabled(false)
        scene.expect(HtmlLocator.role("alert")).toBeAbsent()
      }).pipe(Effect.provide(settings))
    )
  ))
