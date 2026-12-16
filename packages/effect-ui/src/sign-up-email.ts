import { type CaptchaTake, withCaptcha } from "./captcha"
import {
  type AuthClient,
  isPasswordCompromisedError
} from "@better-auth-ui/core"
import { Command } from "effect/ui"
import { Effect, Layer, Option, Redacted, Schema } from "effect"
import { AuthSettings } from "./auth-layer"
import { outcomeCase, withOutcomeCases } from "./outcome-schema"
import {
  makeSignUpFieldAdmission,
  optionalSignUpFieldValues,
  type SignUpFieldAdmission,
  type SignUpFieldValues
} from "./sign-up-fields"

const cases = {
  Accepted: outcomeCase("Accepted", {}),
  Rejected: outcomeCase("Rejected", {}),
  Unconfirmed: outcomeCase("Unconfirmed", {}),
  PasswordCompromised: outcomeCase("PasswordCompromised", {})
}

export const SignUpOutcome = withOutcomeCases(
  Schema.Union([
    cases.Accepted.member,
    cases.Rejected.member,
    cases.Unconfirmed.member
  ]),
  {
    Accepted: cases.Accepted.constructor,
    Rejected: cases.Rejected.constructor,
    Unconfirmed: cases.Unconfirmed.constructor
  }
)

export const SignUpEmailDetailedOutcome = withOutcomeCases(
  Schema.Union([SignUpOutcome, cases.PasswordCompromised.member]),
  {
    ...SignUpOutcome.cases,
    PasswordCompromised: cases.PasswordCompromised.constructor
  }
)

export const signUpWithEmailInput = Schema.Struct({
  name: Schema.Redacted(Schema.String),
  email: Schema.Redacted(Schema.String),
  password: Schema.Redacted(Schema.String),
  additionalFields: optionalSignUpFieldValues
})

export const signUpInput = Schema.Struct({
  ...signUpWithEmailInput.fields,
  username: Schema.Redacted(Schema.String),
  displayUsername: Schema.optionalKey(Schema.Redacted(Schema.String))
})

export class SignUpEmail extends Command.Service<SignUpEmail>()(
  "auth/SignUpEmail",
  { args: signUpInput.fields, success: SignUpOutcome }
) {
  /** Opt in to configured registration fields using a Username-enabled client. */
  static readonly layerWithAdditionalFields =
    settingsRegistrationLayer(usernameLayer)

  static readonly layerWithCaptcha = (
    take: CaptchaTake
  ): Layer.Layer<SignUpEmail, never, AuthSettings> =>
    settingsRegistrationLayer(usernameLayer, take)
}

export class SignUpEmailDetailed extends Command.Service<SignUpEmailDetailed>()(
  "auth/SignUpEmailDetailed",
  { args: signUpInput.fields, success: SignUpEmailDetailedOutcome }
) {
  /** Opt in to configured fields and detailed breach feedback with Username. */
  static readonly layerWithAdditionalFields = settingsRegistrationLayer(
    usernameDetailedLayer
  )

  static readonly layerWithCaptcha = (
    take: CaptchaTake
  ): Layer.Layer<SignUpEmailDetailed, never, AuthSettings> =>
    settingsRegistrationLayer(usernameDetailedLayer, take)
}

export class SignUpWithEmail extends Command.Service<SignUpWithEmail>()(
  "auth/SignUpWithEmail",
  { args: signUpWithEmailInput.fields, success: SignUpOutcome }
) {
  /** Opt in to configured registration fields without the Username plugin. */
  static readonly layerWithAdditionalFields =
    settingsRegistrationLayer(emailLayer)

  static readonly layerWithCaptcha = (
    take: CaptchaTake
  ): Layer.Layer<SignUpWithEmail, never, AuthSettings> =>
    settingsRegistrationLayer(emailLayer, take)
}

export class SignUpWithEmailDetailed extends Command.Service<SignUpWithEmailDetailed>()(
  "auth/SignUpWithEmailDetailed",
  { args: signUpWithEmailInput.fields, success: SignUpEmailDetailedOutcome }
) {
  /** Opt in to configured fields and detailed breach feedback without Username. */
  static readonly layerWithAdditionalFields =
    settingsRegistrationLayer(emailDetailedLayer)

  static readonly layerWithCaptcha = (
    take: CaptchaTake
  ): Layer.Layer<SignUpWithEmailDetailed, never, AuthSettings> =>
    settingsRegistrationLayer(emailDetailedLayer, take)
}

type Reply<Data> = Promise<{ data: Data | null; error: unknown }>

function requestOptions(signal: AbortSignal) {
  return {
    signal,
    throw: false,
    retry: 0,
    disableSignal: true,
    redirect: "error",
    cache: "no-store",
    onSuccess({ data }: { data: unknown }) {
      // Runs before Better Auth's redirect plugin.
      if (
        data &&
        typeof data === "object" &&
        "redirect" in data &&
        data.redirect
      ) {
        throw new Error("Unexpected auth redirect")
      }
    }
  } as const
}

type User = { id?: unknown }

type EmailFields = { name: string; email: string; password: string }

type UsernameFields = EmailFields & {
  username: string
  displayUsername?: string
}

export type SignUpClient<Fields> = {
  signUp: {
    email: (
      options: Fields & { fetchOptions: ReturnType<typeof requestOptions> }
    ) => Reply<{ user?: User | null; token?: unknown }>
  }
  getSession: (options: {
    query: { disableCookieCache: true; disableRefresh: true }
    fetchOptions: ReturnType<typeof requestOptions>
  }) => Reply<{ session?: { userId?: unknown } | null; user?: User | null }>
}

const noAdditionalFields = makeSignUpFieldAdmission([])

function settingsRegistrationLayer<Service>(
  registration: (
    client: AuthClient,
    admit: SignUpFieldAdmission,
    take?: CaptchaTake
  ) => Layer.Layer<Service>,
  take?: CaptchaTake
): Layer.Layer<Service, never, AuthSettings> {
  return AuthSettings.pipe(
    Effect.map(({ authClient, additionalFields }) =>
      registration(authClient, makeSignUpFieldAdmission(additionalFields), take)
    ),
    Layer.unwrap
  )
}

export function signUpEmailLayer(
  client: SignUpClient<UsernameFields>,
  take?: CaptchaTake
): Layer.Layer<SignUpEmail> {
  return usernameLayer(client, noAdditionalFields, take)
}

export function usernameLayer(
  client: SignUpClient<UsernameFields>,
  admit: SignUpFieldAdmission,
  take?: CaptchaTake
): Layer.Layer<SignUpEmail> {
  return SignUpEmail.toLayer((args) =>
    register(client, {
      take,
      readFields: () => readUsernameFields(args),
      reportCompromise: false,
      admit,
      additionalFields: args.additionalFields
    }).pipe(Effect.map(withoutCompromise))
  )
}

export function signUpEmailDetailedLayer(
  client: SignUpClient<UsernameFields>,
  take?: CaptchaTake
): Layer.Layer<SignUpEmailDetailed> {
  return usernameDetailedLayer(client, noAdditionalFields, take)
}

function usernameDetailedLayer(
  client: SignUpClient<UsernameFields>,
  admit: SignUpFieldAdmission,
  take?: CaptchaTake
) {
  return SignUpEmailDetailed.toLayer((args) =>
    register(client, {
      take,
      readFields: () => readUsernameFields(args),
      reportCompromise: true,
      admit,
      additionalFields: args.additionalFields
    })
  )
}

export function signUpWithEmailLayer(
  client: SignUpClient<EmailFields>,
  take?: CaptchaTake
): Layer.Layer<SignUpWithEmail> {
  return emailLayer(client, noAdditionalFields, take)
}

export function emailLayer(
  client: SignUpClient<EmailFields>,
  admit: SignUpFieldAdmission,
  take?: CaptchaTake
): Layer.Layer<SignUpWithEmail> {
  return SignUpWithEmail.toLayer((args) =>
    register(client, {
      take,
      readFields: () => readEmailFields(args),
      reportCompromise: false,
      admit,
      additionalFields: args.additionalFields
    }).pipe(Effect.map(withoutCompromise))
  )
}

export function signUpWithEmailDetailedLayer(
  client: SignUpClient<EmailFields>,
  take?: CaptchaTake
): Layer.Layer<SignUpWithEmailDetailed> {
  return emailDetailedLayer(client, noAdditionalFields, take)
}

function emailDetailedLayer(
  client: SignUpClient<EmailFields>,
  admit: SignUpFieldAdmission,
  take?: CaptchaTake
) {
  return SignUpWithEmailDetailed.toLayer((args) =>
    register(client, {
      take,
      readFields: () => readEmailFields(args),
      reportCompromise: true,
      admit,
      additionalFields: args.additionalFields
    })
  )
}

function withoutCompromise(
  outcome: typeof SignUpEmailDetailedOutcome.Type
): typeof SignUpOutcome.Type {
  return SignUpEmailDetailedOutcome.isAnyOf(["PasswordCompromised"])(outcome)
    ? SignUpOutcome.cases.Unconfirmed.make({})
    : outcome
}

function readEmailFields(
  args: typeof signUpWithEmailInput.Type
): Option.Option<EmailFields> {
  const name = Redacted.value(args.name)
  const email = Redacted.value(args.email).trim().toLowerCase()
  const password = Redacted.value(args.password)

  if (!name.trim() || !email || password.length < 8 || password.length > 128) {
    return Option.none()
  }

  return Option.some({ name, email, password })
}

function readUsernameFields(
  args: typeof signUpInput.Type
): Option.Option<UsernameFields> {
  const maybeFields = readEmailFields(args)
  const username = Redacted.value(args.username)

  if (Option.isNone(maybeFields) || !username.trim()) {
    return Option.none()
  }

  const { name, email, password } = maybeFields.value
  return Option.some({
    name,
    email,
    username,
    password,
    ...(args.displayUsername !== undefined && {
      displayUsername: Redacted.value(args.displayUsername)
    })
  })
}

function register<Fields>(
  client: SignUpClient<Fields>,
  {
    readFields,
    take,
    reportCompromise,
    admit,
    additionalFields
  }: Readonly<{
    take: CaptchaTake | undefined
    readFields: () => Option.Option<Fields>
    reportCompromise: boolean
    admit: SignUpFieldAdmission
    additionalFields: Redacted.Redacted<SignUpFieldValues> | undefined
  }>
) {
  return Effect.tryPromise(
    async (signal): Promise<typeof SignUpEmailDetailedOutcome.Type> => {
      const maybeFields = readFields()
      if (Option.isNone(maybeFields)) {
        return SignUpOutcome.cases.Rejected.make({})
      }

      signal.throwIfAborted()
      const maybeAdmittedFields = admit(additionalFields)
      if (Option.isNone(maybeAdmittedFields)) {
        return SignUpOutcome.cases.Rejected.make({})
      }

      const fetchOptions = requestOptions(signal)
      const signup = await withCaptcha(
        take,
        {
          ...maybeFields.value,
          ...maybeAdmittedFields.value,
          fetchOptions
        },
        (input) => client.signUp.email(input)
      )
      signal.throwIfAborted()

      const writeError = signup.error
      if (
        reportCompromise &&
        signup.data === null &&
        typeof writeError === "object" &&
        writeError !== null &&
        (!("status" in writeError) || writeError.status === 400) &&
        !("redirect" in writeError && writeError.redirect) &&
        isPasswordCompromisedError(writeError)
      ) {
        return SignUpEmailDetailedOutcome.cases.PasswordCompromised.make({})
      }

      const id = signup.data?.user?.id
      const token = signup.data?.token
      if (
        writeError !== null ||
        typeof id !== "string" ||
        !id ||
        typeof token !== "string" ||
        !token
      ) {
        return SignUpOutcome.cases.Unconfirmed.make({})
      }

      const { data, error } = await client.getSession({
        query: { disableCookieCache: true, disableRefresh: true },
        fetchOptions
      })
      signal.throwIfAborted()

      const confirmed =
        error === null && data?.user?.id === id && data.session?.userId === id

      return confirmed
        ? SignUpOutcome.cases.Accepted.make({})
        : SignUpOutcome.cases.Unconfirmed.make({})
    }
  ).pipe(Effect.orElseSucceed(() => SignUpOutcome.cases.Unconfirmed.make({})))
}
