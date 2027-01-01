import { evaluatePasswordStrength } from "@better-auth-ui/effect-ui"
import { Array, Effect, Schema } from "effect"
import { Component, Mount } from "effect/ui"
import type { Html } from "effect/ui/html"

const copySchema = Schema.Struct({
  passwordStrength: Schema.String,
  passwordWeak: Schema.String,
  passwordFair: Schema.String,
  passwordGood: Schema.String,
  passwordStrong: Schema.String
})

export type PasswordStrengthCopy = typeof copySchema.Type

export const ObservePasswordStrength = Mount.make(
  "ObservePasswordStrength",
  { args: { copy: copySchema, minLength: Schema.Number } },
  (meter: HTMLDivElement, { copy, minLength }) => {
    const input = meter.parentElement?.querySelector<HTMLInputElement>(
      'input[autocomplete="new-password"]'
    )
    const title = meter.querySelector('[data-slot="password-strength-title"]')
    const rating = meter.querySelector('[data-slot="password-strength-rating"]')

    if (!input || !title || !rating) {
      return Effect.succeed(Component.noop)
    }

    const segments = meter.querySelectorAll<HTMLSpanElement>(
      'span[data-slot="password-strength-segment"]'
    )
    const labels = {
      weak: copy.passwordWeak,
      fair: copy.passwordFair,
      good: copy.passwordGood,
      strong: copy.passwordStrong
    }
    // Password text stays in the DOM; no observer message carries it.
    const refresh = () => {
      const { score, level } = evaluatePasswordStrength(input.value, {
        minLength
      })

      meter.hidden = level === "empty"
      const titleText = level === "empty" ? "" : `${copy.passwordStrength}: `
      const ratingText = level === "empty" ? "" : labels[level]
      if (title.textContent !== titleText) title.textContent = titleText
      if (rating.textContent !== ratingText) rating.textContent = ratingText
      segments.forEach((segment, index) => {
        if (index < score) segment.dataset["filled"] = level
        else delete segment.dataset["filled"]
      })
    }

    return Effect.scoped(
      Effect.acquireRelease(
        Effect.sync(() => {
          refresh()
          input.addEventListener("input", refresh)
          input.addEventListener("change", refresh)
        }),
        () =>
          Effect.sync(() => {
            input.removeEventListener("input", refresh)
            input.removeEventListener("change", refresh)
          })
      ).pipe(Effect.andThen(Effect.never))
    )
  }
)

const segmentKeys = ["weak", "fair", "good", "strong"]
const segmentClass =
  "h-1 flex-1 rounded-full bg-muted transition-colors data-[filled=weak]:bg-destructive data-[filled=fair]:bg-amber-500 data-[filled=good]:bg-primary data-[filled=strong]:bg-emerald-500"

export function renderPasswordStrengthMeter<Msg>(
  h: Html.H<Msg>,
  {
    passwordStrength,
    passwordWeak,
    passwordFair,
    passwordGood,
    passwordStrong
  }: PasswordStrengthCopy,
  minLength: number
) {
  return h.div
    .attrs({ "data-slot": "password-strength-meter", hidden: "" })
    .class("flex flex-col gap-1.5")
    .onMount(
      ObservePasswordStrength({
        copy: {
          passwordStrength,
          passwordWeak,
          passwordFair,
          passwordGood,
          passwordStrong
        },
        minLength
      })
    )
    .children(
      h.div
        .attr("aria-hidden", "true")
        .class("flex gap-1")
        .children(
          ...Array.map(segmentKeys, (key) =>
            h.span
              .key(key)
              .attr("data-slot", "password-strength-segment")
              .class(segmentClass)
          )
        ),
      h.p
        .attrs({
          role: "status",
          "aria-live": "polite",
          "aria-atomic": "true"
        })
        .class("text-xs text-muted-foreground")
        .children(
          h.span.attr("data-slot", "password-strength-title"),
          h.span
            .attr("data-slot", "password-strength-rating")
            .class("font-medium text-foreground")
        )
    )
}
