import { Button } from "#ui/button"
import type { Html } from "effect/ui/html"
import {
  SignInAnonymous,
  SignInAnonymousOutcome
} from "@better-auth-ui/effect-ui"
import { Effect, Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"

export const guestMessages = {
  RequestedGuestEntry: {},
  SettledGuestEntry: { outcome: SignInAnonymousOutcome }
}
export const GuestMessage = UiSchema.TaggedEnum(guestMessages)

export const GuestPhase = Schema.Literals(["pending", "failed", "confirmed"])

const RequestGuestEntry = Command.make("RequestGuestEntry", { args: {} }, () =>
  Effect.gen(function* () {
    const service = yield* Effect.serviceOption(SignInAnonymous)
    if (Option.isNone(service)) return "Unavailable" as const
    return yield* SignInAnonymous.make({}).effect.pipe(
      Effect.provideService(SignInAnonymous, service.value)
    )
  })
)

export const requestGuestEntry = () =>
  RequestGuestEntry.make().pipe(
    Command.map((outcome) => GuestMessage.SettledGuestEntry({ outcome }))
  )

export function AnonymousButton<Msg>(
  h: Html.H<Msg>,
  options: {
    readonly label: string
    readonly disabled: boolean
    readonly pending: boolean
    readonly failed: boolean
    readonly onPress: Msg
  }
) {
  const { disabled, failed, label, onPress, pending } = options
  return h.div.class("grid gap-2").children(
    Button(h, {
      props: { type: "button", disabled: disabled || pending },
      onPress,
      variant: "outline",
      class: "w-full"
    })
      .attr("aria-busy", pending ? "true" : undefined)
      .children(
        h.svg
          .attrs({
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            "stroke-width": "2",
            "stroke-linecap": "round",
            "aria-hidden": "true",
            "data-icon": "inline-start"
          })
          .class("size-4", pending && "animate-spin")
          .children(
            pending
              ? h.path.attr("d", "M21 12a9 9 0 1 1-6.219-8.56")
              : h.g.children(
                  h.circle.attrs({ cx: "12", cy: "8", r: "5" }),
                  h.path.attr("d", "M20 21a8 8 0 0 0-16 0")
                )
          ),
        label
      ),
    failed &&
      h.p
        .attr("role", "alert")
        .class("text-sm text-destructive")
        .children("Could not confirm guest sign-in.")
  )
}
