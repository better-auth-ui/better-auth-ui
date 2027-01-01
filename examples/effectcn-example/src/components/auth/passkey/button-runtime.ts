import {
  isConditionalMediationAvailable,
  SignInPasskey,
  SignInPasskeyOutcome
} from "@better-auth-ui/effect-ui"
import { Array, Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Button } from "#ui/button"

export const ProbeConditionalMediation = Command.make(
  "ProbeConditionalMediation",
  {},
  () => Effect.promise(isConditionalMediationAvailable)
)
const Message = UiSchema.TaggedEnum({
  CheckedMediation: { available: Schema.Boolean },
  PressedPasskey: {},
  SettledPasskey: { autoFill: Schema.Boolean, outcome: SignInPasskeyOutcome }
})
const Event = UiSchema.TaggedEnum({ SignedIn: {} })
const request = (autoFill: boolean) =>
  SignInPasskey.make({ autoFill }).pipe(
    Command.map((outcome) => Message.SettledPasskey({ outcome, autoFill }))
  )
const fingerprint = [
  "M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4",
  "M14 13.12c0 2.38 0 6.38-1 8.88",
  "M17.29 21.02c.12-.6.43-2.3.5-3.02",
  "M2 12a10 10 0 0 1 18-6",
  "M2 16h.01",
  "M21.8 16c.2-2 .131-5.354 0-6",
  "M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2",
  "M8.65 22c.21-.66.45-1.32.57-2",
  "M9 6.8a6 6 0 0 1 9 5.2v2"
] as const

export const PasskeyButtonRuntime = Html.component({
  name: "PasskeyButtonRuntime",
  props: Schema.Struct({
    className: Schema.optionalKey(Schema.String),
    autoFill: Schema.Boolean,
    label: Schema.String,
    disabled: Schema.Boolean,
    error: Schema.String
  }),
  model: Schema.Literals([
    "probing",
    "ready",
    "conditional",
    "explicit",
    "failed",
    "confirmed"
  ]),
  message: Message,
  events: Event,
  restore: false
}).make({
  init: ($) =>
    $.props.autoFill
      ? $.set("probing").run(
          ProbeConditionalMediation.make().pipe(
            Command.map((available) => Message.CheckedMediation({ available }))
          )
        )
      : "ready",
  update: {
    CheckedMediation: ($, { available }) =>
      $.model !== "probing"
        ? $
        : available && !$.props.disabled
          ? $.set("conditional").run(request(true))
          : "ready",
    PressedPasskey: ($) =>
      $.props.disabled || $.model === "explicit" || $.model === "confirmed"
        ? $
        : $.set("explicit").run(request(false)),
    SettledPasskey: ($, { autoFill, outcome }) => {
      if ($.model !== (autoFill ? "conditional" : "explicit")) return $
      if (outcome === "SignedIn")
        return $.set("confirmed").emit(Event.SignedIn())
      return !autoFill && outcome === "Unavailable" ? "failed" : "ready"
    }
  },
  view: (h, phase) =>
    h.div.class("grid gap-2").children(
      Button(h, {
        props: {
          type: "button",
          disabled:
            h.props.disabled || phase === "explicit" || phase === "confirmed"
        },
        variant: "outline",
        class: `${h.props.className ?? "h-8 w-full rounded-[10px] dark:bg-input/30 dark:hover:bg-input/50"} [&_svg]:size-4`,
        onPress: Message.PressedPasskey()
      })
        .attr("data-slot", "passkey-button")
        .attr("aria-busy", phase === "explicit" ? "true" : undefined)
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
            .class("size-4", phase === "explicit" && "animate-spin")
            .children(
              ...Array.map(
                phase === "explicit"
                  ? ["M21 12a9 9 0 1 1-6.219-8.56"]
                  : fingerprint,
                (path) => h.path.attr("d", path)
              )
            ),
          h.props.label
        ),
      phase === "failed" &&
        h.p
          .attr("role", "alert")
          .class("text-sm text-destructive")
          .children(h.props.error)
    )
})
