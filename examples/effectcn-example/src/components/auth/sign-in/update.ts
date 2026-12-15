import { localization } from "@better-auth-ui/effect-ui"
import { requestGuestEntry } from "../anonymous/anonymous-button"
import { Option, Redacted, Struct } from "effect"
import type { Component } from "effect/ui"
import { evolve } from "effect/ui/UiStruct"
import { focusPassword, type SubmitSignIn } from "./commands"
import {
  checkIdentifier,
  checkPassword,
  editing,
  Phase,
  SignInMessage,
  type SignInCopy,
  type SignInModel,
  type SignInProps
} from "./definition"

type Message = typeof SignInMessage.Type
type Methods = typeof SignInMessage.cases.ChallengeRequired.Type.methods
type Props = typeof SignInProps.Type

type SignInUpdate<R, Event> = (
  $: Component.Update<SignInModel, Message, Event, Props>,
  message: Message
) => SignInModel | Component.Step<SignInModel, Message, Event, R>

export const signInUpdate =
  <R, Event>({
    submit,
    usernameEnabled,
    signedIn,
    challengeRequired,
    copy = localization.auth,
    passwordEnabled = true,
    guestEnabled = false
  }: {
    readonly copy?: SignInCopy | undefined
    readonly passwordEnabled?: boolean
    readonly guestEnabled?: boolean
    readonly submit: SubmitSignIn<R>
    readonly usernameEnabled: boolean
    readonly signedIn: Event
    readonly challengeRequired?: (methods: Methods) => Event
  }): SignInUpdate<R, Event> =>
  ($, message) =>
    SignInMessage.match(message, {
      OneTapRejected: ({ message: promptError }) =>
        Phase.is("Editing")($.model.phase)
          ? $.evolve({ phase: evolve($.model.phase, { promptError }) })
          : $.model,
      ConfirmedOneTap: () =>
        $.evolve({ phase: Phase.Accepted(), visible: false }).emit(signedIn),
      OneTapChallengeRequired: ({ methods }) =>
        challengeRequired
          ? $.evolve({ phase: Phase.Continuing(), visible: false }).emit(
              challengeRequired(methods)
            )
          : $.model,
      ConfirmedEthereum: () =>
        Phase.is("Editing")($.model.phase)
          ? $.evolve({ phase: Phase.Accepted() }).emit(signedIn)
          : $.model,
      ConfirmedPasskey: () =>
        Phase.is("Editing")($.model.phase)
          ? $.evolve({ phase: Phase.Accepted() }).emit(signedIn)
          : $.model,
      RequestedGuestEntry: () =>
        guestEnabled &&
        Phase.is("Editing")($.model.phase) &&
        $.model.guest !== "pending" &&
        $.model.guest !== "confirmed"
          ? $.evolve({ guest: "pending" }).run(requestGuestEntry())
          : $.model,

      SettledGuestEntry: ({ outcome }) =>
        $.model.guest !== "pending"
          ? $.model
          : outcome === "Confirmed"
            ? $.evolve({ guest: "confirmed" }).emit(signedIn)
            : $.evolve({ guest: "failed" }),

      Submitted: ({ email, password, rememberMe }) => {
        if (
          !passwordEnabled ||
          !Phase.is("Editing")($.model.phase) ||
          $.model.guest === "pending" ||
          $.model.guest === "confirmed"
        ) {
          return $.model
        }

        const address = Redacted.value(email).trim()
        const maybeNextEmailError = Option.fromUndefinedOr(
          checkIdentifier(address, usernameEnabled, copy)
        )
        const maybeNextPasswordError = Option.fromUndefinedOr(
          checkPassword(Redacted.value(password), copy)
        )

        if (
          Option.isSome(maybeNextEmailError) ||
          Option.isSome(maybeNextPasswordError)
        ) {
          return $.evolve({
            phase: editing({
              maybeEmailError: maybeNextEmailError,
              maybePasswordError: maybeNextPasswordError
            })
          })
        }

        return $.set({
          ...Struct.omit($.model, ["guest"]),
          phase: Phase.Pending()
        }).run(submit({ email: Redacted.make(address), password, rememberMe }))
      },

      EditedEmail: ({ issue }) =>
        Phase.is("Editing")($.model.phase)
          ? $.evolve({
              phase: evolve($.model.phase, {
                maybeEmailError: Option.fromUndefinedOr(issue),
                maybeError: Option.none()
              })
            })
          : $.model,

      EditedPassword: ({ issue }) =>
        Phase.is("Editing")($.model.phase)
          ? $.evolve({
              phase: evolve($.model.phase, {
                maybePasswordError: Option.fromUndefinedOr(issue),
                maybeError: Option.none()
              })
            })
          : $.model,

      ToggledPassword: () => $.evolve({ visible: !$.model.visible }),

      ToggledRememberMe: ({ checked }) => $.evolve({ remembered: checked }),

      RequestedPasswordFocus: () =>
        Phase.is("Editing")($.model.phase) ? $.run(focusPassword()) : $.model,

      SettledPasswordFocus: () => $.model,

      Rejected: ({ reason }) =>
        Phase.is("Pending")($.model.phase)
          ? $.evolve({ phase: editing({ maybeError: Option.some(reason) }) })
          : $.model,

      Accepted: () =>
        Phase.is("Pending")($.model.phase)
          ? $.evolve({ phase: Phase.Accepted(), visible: false }).emit(signedIn)
          : $.model,

      ChallengeRequired: ({ methods }) => {
        if (!Phase.is("Pending")($.model.phase)) return $.model

        if (challengeRequired) {
          return $.evolve({ phase: Phase.Continuing(), visible: false }).emit(
            challengeRequired(methods)
          )
        }

        return $.evolve({
          phase: editing({ maybeError: Option.some("unavailable") }),
          visible: false
        })
      }
    })
