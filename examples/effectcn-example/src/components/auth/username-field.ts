import type { UsernameAuthClient } from "@better-auth-ui/core/plugins/username"
import { usernameLocalization } from "@better-auth-ui/core/plugins/username"
import { AuthSettings } from "@better-auth-ui/effect-ui"
import { Effect, Option, Schema } from "effect"
import { Component, Mount } from "effect/ui"
import type { Html } from "effect/ui/html"
import { usernameAvailability } from "./username-field-availability"

const text = Schema.optionalKey(Schema.String)
export const UsernameFieldOptions = Schema.Struct({
  displayUsername: Schema.optionalKey(Schema.Boolean),
  isUsernameAvailable: Schema.optionalKey(Schema.Boolean),
  minUsernameLength: Schema.optionalKey(Schema.Number),
  maxUsernameLength: Schema.optionalKey(Schema.Number),
  usernamePrefix: text,
  localization: Schema.optionalKey(
    Schema.Struct({
      username: text,
      usernamePlaceholder: text,
      usernameOrEmailPlaceholder: text,
      usernameAvailable: text,
      usernameTaken: text,
      displayUsername: text,
      displayUsernamePlaceholder: text
    })
  )
})

const ObserveAvailability = Mount.make(
  "ObserveUsernameAvailability",
  { args: { available: Schema.String, taken: Schema.String } },
  (root: HTMLDivElement, copy) =>
    Effect.gen(function* () {
      const settings = yield* Effect.serviceOption(AuthSettings)
      const input = root.querySelector<HTMLInputElement>(
        'input[name="username"]'
      )
      const status = root.querySelector('[role="status"]')
      if (Option.isNone(settings) || !input || !status) return Component.noop
      const client: typeof settings.value.authClient &
        Partial<Pick<UsernameAuthClient, "isUsernameAvailable">> =
        settings.value.authClient
      const observer = usernameAvailability({
        current: input.defaultValue,
        check: async (username) => {
          const response = await client.isUsernameAvailable?.({
            username,
            fetchOptions: {
              redirect: "error",
              cache: "no-store",
              retry: 0,
              throw: false
            }
          })
          if (!response || response.error) return undefined
          return typeof response.data.available === "boolean"
            ? response.data.available
            : undefined
        },
        render: (result) => {
          const label = result ? copy.available : copy.taken
          status.textContent = result === undefined ? "" : label
        }
      })
      const edit = () => {
        observer.edit(input.value)
      }
      return yield* Effect.scoped(
        Effect.acquireRelease(
          Effect.sync(() => {
            input.addEventListener("input", edit)
          }),
          () =>
            Effect.sync(() => {
              input.removeEventListener("input", edit)
              observer.dispose()
            })
        ).pipe(Effect.andThen(Effect.never))
      )
    })
)

export function usernameFields<Msg>(
  h: Html.H<Msg>,
  options: typeof UsernameFieldOptions.Type,
  {
    disabled,
    username,
    displayUsername,
    inputClass,
    labelClass = "grid gap-2 text-sm font-medium"
  }: {
    disabled: boolean
    username?: string | null
    displayUsername?: string | null
    inputClass: string
    labelClass?: string
  }
) {
  const copy = { ...usernameLocalization, ...options.localization }
  const raw = h.div.class("grid gap-2").children(
    h.label.class(labelClass).children(
      copy.username,
      h.span.class("flex items-center gap-2").children(
        options.usernamePrefix &&
          h.span.attr("aria-hidden", "true").children(options.usernamePrefix),
        h.input
          .attrs({
            type: "text",
            name: "username",
            value: username ?? undefined,
            autocomplete: "username",
            placeholder: copy.usernamePlaceholder,
            minlength: globalThis.String(options.minUsernameLength ?? 3),
            maxlength: globalThis.String(options.maxUsernameLength ?? 30),
            required: "",
            disabled: disabled ? "" : undefined,
            "data-slot": "input"
          })
          .class(inputClass)
      )
    ),
    options.isUsernameAvailable &&
      h.span
        .attrs({ role: "status", "aria-live": "polite" })
        .class("text-xs text-muted-foreground")
  )
  return h.div.class("grid gap-4").children(
    options.isUsernameAvailable
      ? raw.onMount(
          ObserveAvailability({
            available: copy.usernameAvailable,
            taken: copy.usernameTaken
          })
        )
      : raw,
    options.displayUsername &&
      h.label.class(labelClass).children(
        copy.displayUsername,
        h.input
          .attrs({
            type: "text",
            name: "displayUsername",
            value: displayUsername ?? undefined,
            placeholder: copy.displayUsernamePlaceholder,
            disabled: disabled ? "" : undefined,
            "data-slot": "input"
          })
          .class(inputClass)
      )
  )
}
