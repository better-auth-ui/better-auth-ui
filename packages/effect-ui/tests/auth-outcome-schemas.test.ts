import { Schema } from "effect"
import { expect, it } from "vitest"
import {
  SignInOutcome,
  SignUpEmailDetailedOutcome,
  SignUpOutcome
} from "../src"

const makeOutcome = (input: typeof SignInOutcome.Type) => {
  SignInOutcome.make(input)
}

it("exposes sign-in case constructors and keeps the union make contract", () => {
  const accepted: typeof SignInOutcome.Type = SignInOutcome.cases.Accepted.make(
    {}
  )
  const rejected: typeof SignInOutcome.Type = SignInOutcome.cases.Rejected.make(
    {
      reason: "rateLimited"
    }
  )

  expect(accepted).toStrictEqual({ _tag: "Accepted" })
  expect(rejected).toStrictEqual({ _tag: "Rejected", reason: "rateLimited" })
  expect(SignInOutcome.make({ _tag: "Accepted" })).toStrictEqual(accepted)
  expect(
    SignInOutcome.make({ _tag: "Rejected", reason: "rateLimited" })
  ).toStrictEqual(rejected)
  expect(() => {
    Reflect.apply(makeOutcome, undefined, [{}])
  }).toThrow(/^Schema validation failed$/u)
  expect(Schema.is(SignInOutcome)({ reason: "rateLimited" })).toBe(false)
  expect(Schema.encodeSync(SignInOutcome)(rejected)).toStrictEqual({
    _tag: "Rejected",
    reason: "rateLimited"
  })
})

it("reuses registration case constructors without widening the legacy schema", () => {
  const accepted = SignUpOutcome.cases.Accepted.make({})
  const rejected = SignUpOutcome.cases.Rejected.make({})
  const unconfirmed = SignUpOutcome.cases.Unconfirmed.make({})
  const compromised = SignUpEmailDetailedOutcome.cases.PasswordCompromised.make(
    {}
  )

  expect(accepted).toStrictEqual({ _tag: "Accepted" })
  expect(rejected).toStrictEqual({ _tag: "Rejected" })
  expect(unconfirmed).toStrictEqual({ _tag: "Unconfirmed" })
  expect(compromised).toStrictEqual({ _tag: "PasswordCompromised" })
  expect(SignUpEmailDetailedOutcome.cases.Accepted).toBe(
    SignUpOutcome.cases.Accepted
  )
  expect(SignUpEmailDetailedOutcome.cases.Rejected).toBe(
    SignUpOutcome.cases.Rejected
  )
  expect(SignUpEmailDetailedOutcome.cases.Unconfirmed).toBe(
    SignUpOutcome.cases.Unconfirmed
  )
  expect(SignUpEmailDetailedOutcome.members[0]).toBe(SignUpOutcome)
  expect(
    SignUpEmailDetailedOutcome.make({ _tag: "PasswordCompromised" })
  ).toStrictEqual(compromised)
  expect(Schema.is(SignUpOutcome)(compromised)).toBe(false)
  expect(Schema.is(SignUpEmailDetailedOutcome)(compromised)).toBe(true)
})

const makeRejected = (
  input: Parameters<typeof SignInOutcome.cases.Rejected.make>[0]
) => {
  SignInOutcome.cases.Rejected.make(input)
}

it("round-trips the public wire cases without admitting a misplaced tag", () => {
  const rejected = SignInOutcome.cases.Rejected.make({ reason: "credentials" })
  const wire = Schema.encodeSync(SignInOutcome)(rejected)
  const json = JSON.stringify(wire)
  expect(json).toBe('{"_tag":"Rejected","reason":"credentials"}')
  const decoded: unknown = JSON.parse(json)
  expect(Schema.decodeUnknownSync(SignInOutcome)(decoded)).toStrictEqual({
    _tag: "Rejected",
    reason: "credentials"
  })

  expect(() => {
    Reflect.apply(makeRejected, undefined, [
      { _tag: "Accepted", reason: "credentials" }
    ])
  }).toThrow(/^Schema validation failed$/u)

  const compromised = SignUpEmailDetailedOutcome.cases.PasswordCompromised.make(
    {}
  )
  const encoded = Schema.encodeSync(SignUpEmailDetailedOutcome)(compromised)
  expect(
    Schema.decodeUnknownSync(SignUpEmailDetailedOutcome)(encoded)
  ).toStrictEqual(compromised)
  expect(Schema.is(SignUpOutcome)(encoded)).toBe(false)
})
