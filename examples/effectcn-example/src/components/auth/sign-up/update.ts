import { requestGuestEntry } from "../anonymous/anonymous-button"
import type { SignUpEmailDetailedOutcome } from "@better-auth-ui/effect-ui"
import type { Command, Component } from "effect/ui"
import { Match, Option, Redacted } from "effect"
import {
  copy,
  minPasswordLength,
  maxPasswordLength,
  Phase,
  EmailSignUpMessage,
  type ManualVerificationOffer,
  type Definition,
  type Message,
  type Model,
  type Props,
  type EmailSubmission,
  type Submitted
} from "./definition"

function passwordIssue(password: Redacted.Redacted) {
  const length = Redacted.value(password).length
  if (length < minPasswordLength) {
    return Option.some(
      copy.tooShort.replace("{{min}}", globalThis.String(minPasswordLength))
    )
  }
  if (length > maxPasswordLength) {
    return Option.some(
      copy.tooLong.replace("{{max}}", globalThis.String(maxPasswordLength))
    )
  }

  return Option.none<string>()
}

function isSubmission<Fields extends EmailSubmission, Outcome>(
  message: Message<Fields, Outcome>
): message is Submitted<Fields> {
  return EmailSignUpMessage.is("Submitted")(message)
}

type RegistrationUpdate<Fields, Outcome, Event, R> = (
  $: Component.Update<Model, Message<Fields, Outcome>, Event, Props>,
  message: Message<Fields, Outcome>
) => Model | Component.Step<Model, Message<Fields, Outcome>, Event, R>

type RegistrationOutcome =
  | typeof SignUpEmailDetailedOutcome.Type
  | typeof ManualVerificationOffer.Type

export const registrationUpdate = <
  Fields extends EmailSubmission,
  Outcome extends RegistrationOutcome,
  Event,
  R
>(
  def: Definition<Fields, Outcome, Event>,
  {
    submit,
    compromisedCopy,
    events,
    guestLabel
  }: {
    readonly submit: (
      message: Submitted<Fields>
    ) => Command.Command<Message<Fields, Outcome>, R>
    readonly guestLabel?: string | undefined
    readonly compromisedCopy: string
    readonly events: {
      readonly signedIn?: Event
      readonly guestSignedIn?: Event
      readonly accepted: Event
      readonly manualVerificationOffered?: (
        offer: typeof ManualVerificationOffer.Type
      ) => Event
      readonly attemptStarted?: Event
      readonly unconfirmed?: Event
    }
  }
): RegistrationUpdate<Fields, Outcome, Event, R> =>
  def.update(
    (
      $,
      message
    ): Model | Component.Step<Model, Message<Fields, Outcome>, Event, R> => {
      if (isSubmission(message)) {
        if (
          !Phase.is("Editing")($.model.phase) ||
          $.model.guest === "pending" ||
          $.model.guest === "confirmed"
        ) {
          return $.model
        }

        const step = events.attemptStarted ? $.emit(events.attemptStarted) : $
        const maybeNextPasswordIssue = passwordIssue(message.password)
        if (Option.isSome(maybeNextPasswordIssue)) {
          return step.evolve({
            phase: Phase.Editing({
              visible: $.model.phase.visible,
              maybePasswordIssue: maybeNextPasswordIssue,
              failed: false
            })
          })
        }

        return step.set({ phase: Phase.Pending() }).run(submit(message))
      }

      const action: Exclude<
        Message<EmailSubmission, RegistrationOutcome>,
        Submitted<EmailSubmission>
      > = message
      return Match.valueTags(action, {
        OneTapRejected: ({ message: promptError }) =>
          Phase.is("Editing")($.model.phase)
            ? $.evolve({
                phase: Phase.Editing({ ...$.model.phase, promptError })
              })
            : $.model,
        ConfirmedOneTap: () =>
          $.evolve({ phase: Phase.Accepted() }).emit(
            events.signedIn ?? events.accepted
          ),
        RequestedGuestEntry: () =>
          (guestLabel !== undefined || $.props.guestLabel !== undefined) &&
          Phase.is("Editing")($.model.phase) &&
          $.model.guest !== "pending" &&
          $.model.guest !== "confirmed"
            ? $.evolve({ guest: "pending" }).run(requestGuestEntry())
            : $.model,

        SettledGuestEntry: ({ outcome }) => {
          if ($.model.guest !== "pending") return $.model
          if (outcome !== "Confirmed") return $.evolve({ guest: "failed" })
          const confirmed = $.evolve({ guest: "confirmed" })
          return events.guestSignedIn !== undefined
            ? confirmed.emit(events.guestSignedIn)
            : confirmed
        },

        ToggledPassword: () => {
          const { phase } = $.model
          return Phase.is("Editing")(phase)
            ? $.evolve({
                phase: Phase.Editing({
                  visible: !phase.visible,
                  maybePasswordIssue: phase.maybePasswordIssue,
                  failed: phase.failed
                })
              })
            : $.model
        },

        EditedPassword: () => {
          const { phase } = $.model
          return Phase.is("Editing")(phase) &&
            Option.isSome(phase.maybePasswordIssue)
            ? $.evolve({
                phase: Phase.Editing({
                  visible: phase.visible,
                  maybePasswordIssue: Option.none(),
                  failed: phase.failed
                })
              })
            : $.model
        },

        Settled: ({ outcome }) => {
          if (!Phase.is("Pending")($.model.phase)) {
            return $.model
          }

          const settledOutcome: RegistrationOutcome = outcome
          return Match.valueTags(settledOutcome, {
            ManualVerificationOffered: (offer) => {
              const editing = $.evolve({
                phase: Phase.Editing({
                  visible: false,
                  maybePasswordIssue: Option.none(),
                  failed: false
                })
              })
              return events.manualVerificationOffered
                ? editing.emit(events.manualVerificationOffered(offer))
                : editing
            },
            PasswordCompromised: () =>
              $.evolve({
                phase: Phase.Editing({
                  visible: false,
                  maybePasswordIssue: Option.some(compromisedCopy),
                  failed: false
                })
              }),

            Unconfirmed: () =>
              events.unconfirmed
                ? $.evolve({
                    phase: Phase.Editing({
                      visible: false,
                      maybePasswordIssue: Option.none(),
                      failed: false
                    })
                  }).emit(events.unconfirmed)
                : $.evolve({
                    phase: Phase.Editing({
                      visible: false,
                      maybePasswordIssue: Option.none(),
                      failed: true
                    })
                  }),

            Rejected: () =>
              $.evolve({
                phase: Phase.Editing({
                  visible: false,
                  maybePasswordIssue: Option.none(),
                  failed: true
                })
              }),

            Accepted: () =>
              $.evolve({ phase: Phase.Accepted() }).emit(events.accepted)
          })
        }
      })
    }
  )
