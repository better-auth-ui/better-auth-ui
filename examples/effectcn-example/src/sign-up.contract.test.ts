import type { SignUpFieldValues } from "@better-auth-ui/effect-ui"
import type { Effect, Redacted } from "effect"
import type { Component } from "effect/ui"
import { expectTypeOf, it } from "vitest"
import type {
  SignUp,
  SignUpMessage,
  signUpWithEmailFromSettings
} from "./components/auth/sign-up"

type SettlementTag<Message> = Extract<
  Message,
  { _tag: "Settled"; outcome: { _tag: string } }
>["outcome"]["_tag"]

type LegacySettlementTag = "Accepted" | "Rejected" | "Unconfirmed"

it("keeps the standalone sign-up settlement tags unchanged", () => {
  expectTypeOf<{
    schema: SettlementTag<typeof SignUpMessage.Type>
    component: SettlementTag<Component.Message<typeof SignUp>>
  }>().toEqualTypeOf<{
    schema: LegacySettlementTag
    component: LegacySettlementTag
  }>()
})

type Submission<Message> = Extract<Message, { _tag: "Submitted" }>
type Fields<Message> = keyof Omit<Submission<Message>, "_tag">
type EmailRegistration = Effect.Success<typeof signUpWithEmailFromSettings>
type EmailMessage<Mode extends EmailRegistration["mode"]> = Component.Message<
  Extract<EmailRegistration, { mode: Mode }>["component"]
>

it("keeps standalone Username and gives settings-bound email modes optional redacted extras", () => {
  expectTypeOf<Fields<typeof SignUpMessage.Type>>().toEqualTypeOf<
    "name" | "email" | "username" | "password"
  >()
  expectTypeOf<Fields<Component.Message<typeof SignUp>>>().toEqualTypeOf<
    "name" | "email" | "username" | "password"
  >()
  type EmailFields = "name" | "email" | "password" | "additionalFields"
  type Extras = {
    readonly additionalFields?: Redacted.Redacted<SignUpFieldValues>
  }
  expectTypeOf<Fields<EmailMessage<"legacy">>>().toEqualTypeOf<EmailFields>()
  expectTypeOf<Fields<EmailMessage<"detailed">>>().toEqualTypeOf<EmailFields>()
  expectTypeOf<
    Pick<Submission<EmailMessage<"legacy">>, "additionalFields">
  >().toEqualTypeOf<Extras>()
  expectTypeOf<
    Pick<Submission<EmailMessage<"detailed">>, "additionalFields">
  >().toEqualTypeOf<Extras>()
})
