import { Array, Option, Schema } from "effect"

export const accountSettingsPath = "/api/auth/account-settings"
const jsonHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer"
}
const failed = (status: number) =>
  Response.json(
    { error: "Account settings request not confirmed" },
    { status, headers: jsonHeaders }
  )

export type CaptureAccountEmailChangeOtp = (message: {
  readonly email: string
  readonly code: string
}) => void | Promise<void>

const Image = Schema.NullOr(
  Schema.String.check(
    Schema.isMaxLength(4096),
    Schema.isPattern(
      /^data:image\/(?:png|webp|jpeg|gif);base64,[A-Za-z0-9+/]+={0,2}$/u
    )
  )
)
const isImage = Schema.is(Image)

async function canDecodeAvatar(image: string): Promise<boolean> {
  const separator = image.indexOf(",")
  const mediaType = image.slice("data:".length, image.indexOf(";"))
  const encoded = image.slice(separator + 1)
  const bytes = Buffer.from(encoded, "base64")
  if (bytes.toString("base64") !== encoded) {
    return false
  }

  const { default: sharp } = await import("sharp")
  const limitInputPixels = 1024 * 1024
  try {
    const raster = sharp(bytes, {
      animated: true,
      failOn: "warning",
      limitInputPixels
    })
    const metadata = await raster.metadata()
    if (
      metadata.mediaType !== mediaType ||
      metadata.width * metadata.height > limitInputPixels
    ) {
      return false
    }

    // Metadata alone reads only the header and does not validate the compressed pixels.
    await raster.raw().toBuffer()
    return true
  } catch {
    return false
  }
}
const SessionId = Schema.String.check(Schema.isPattern(/^[\w-]{1,128}$/u))
const ProviderEmail = Schema.String.check(Schema.isMaxLength(254))
const FixtureEmail = ProviderEmail.check(
  Schema.isPattern(/^[^@\s]+@[^@\s]+\.test$/iu)
)
const profileInputs = Schema.Struct({
  name: Schema.optionalKey(
    Schema.String.check(Schema.isMaxLength(128), Schema.isPattern(/\S/u))
  ),
  username: Schema.optionalKey(Schema.String.check(Schema.isPattern(/\S/u))),
  displayUsername: Schema.optionalKey(Schema.String),
  image: Schema.optionalKey(Image)
})
const strict = { onExcessProperty: "error" } as const
const profileBody = Schema.decodeUnknownOption(profileInputs, strict)
const requestEmailBody = (newEmail: typeof ProviderEmail) =>
  Schema.decodeUnknownOption(Schema.Struct({ newEmail }), strict)
const confirmEmailBody = (length: number, newEmail: typeof ProviderEmail) =>
  Schema.decodeUnknownOption(
    Schema.Struct({
      newEmail,
      otp: Schema.String.check(
        Schema.isMinLength(length),
        Schema.isMaxLength(length),
        Schema.isPattern(/^\d+$/u)
      )
    }),
    strict
  )
const sessionBody = Schema.decodeUnknownOption(
  Schema.Struct({ sessionId: SessionId }),
  strict
)

const identity = {
  session: Schema.Struct({
    id: SessionId,
    userId: Schema.String,
    token: Schema.String
  }),
  user: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    email: Schema.String,
    image: Schema.optionalKey(Schema.NullOr(Schema.String)),
    username: Schema.optionalKey(Schema.NullOr(Schema.String)),
    displayUsername: Schema.optionalKey(Schema.NullOr(Schema.String)),
    emailVerified: Schema.Boolean
  })
}
const Identity = Schema.Struct(identity)
const decodeCurrent = Schema.decodeUnknownOption(Identity)
const decodeMembers = Schema.decodeUnknownOption(Schema.Array(Identity))
type ActiveIdentity = typeof Identity.Type
type AccountUser = typeof identity.user.Type

const providerRoute = {
  profile: "/update-user",
  emailRequest: "/email-otp/request-email-change",
  emailConfirm: "/email-otp/change-email",
  list: "/multi-session/list-device-sessions",
  switch: "/multi-session/set-active",
  remove: "/multi-session/revoke",
  revokeCurrent: "/revoke-session",
  signOut: "/sign-out"
} as const

type Provider = {
  readonly readSession: (headers: Headers) => Promise<unknown>
  readonly dispatch: (request: globalThis.Request) => Promise<Response>
}
type Operation =
  | "read"
  | "profile"
  | "emailRequest"
  | "emailConfirm"
  | "switch"
  | "remove"

function identifyOperation(
  path: string,
  method: string
): Option.Option<Operation> {
  if (method === "GET" && path === accountSettingsPath) {
    return Option.some("read")
  }
  if (method !== "POST") {
    return Option.none()
  }

  switch (path) {
    case `${accountSettingsPath}/profile`: {
      return Option.some("profile")
    }
    case `${accountSettingsPath}/email/request`: {
      return Option.some("emailRequest")
    }
    case `${accountSettingsPath}/email/confirm`: {
      return Option.some("emailConfirm")
    }
    case `${accountSettingsPath}/sessions/switch`: {
      return Option.some("switch")
    }
    case `${accountSettingsPath}/sessions/remove`: {
      return Option.some("remove")
    }
    default: {
      return Option.none()
    }
  }
}

async function readInput(request: globalThis.Request) {
  if (
    request.headers
      .get("Content-Type")
      ?.split(";", 1)[0]
      ?.trim()
      .toLowerCase() !== "application/json" ||
    !request.body
  ) {
    return { status: 400 } as const
  }

  const reader = request.body.getReader()
  const deadline = AbortSignal.timeout(2000)
  const cancel = () => {
    void reader.cancel().catch(() => undefined)
  }
  deadline.addEventListener("abort", cancel, { once: true })
  const bytes = new Uint8Array(8192)
  let length = 0
  try {
    for (;;) {
      const chunk = await reader.read()
      if (deadline.aborted) {
        return { status: 408 } as const
      }
      if (chunk.done) {
        const value: unknown = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(
            bytes.subarray(0, length)
          )
        )
        return { value }
      }
      if (chunk.value.byteLength > bytes.byteLength - length) {
        cancel()
        return { status: 413 } as const
      }
      bytes.set(chunk.value, length)
      length += chunk.value.byteLength
    }
  } catch {
    return { status: 400 } as const
  } finally {
    deadline.removeEventListener("abort", cancel)
    reader.releaseLock()
  }
}

function profileFor(user: AccountUser, includeDisplayUsername = false) {
  const { name, username, email, emailVerified, image } = user
  return {
    name,
    username: username ?? null,
    ...(includeDisplayUsername &&
      user.displayUsername !== undefined && {
        displayUsername: user.displayUsername
      }),
    email,
    emailVerified,
    image: isImage(image) ? image : null
  }
}

function sessionRow({ session, user }: ActiveIdentity, active: boolean) {
  const { name, email, image } = profileFor(user)
  return { sessionId: session.id, name, email, image, active }
}

function providerRequest(request: globalThis.Request, origin: string) {
  return (route: string, body?: object) => {
    // Only the provider receives the browser's signed cookies and mutation body.
    const headers = new Headers()
    const cookies = request.headers.get("Cookie")
    if (cookies) {
      headers.set("Cookie", cookies)
    }
    if (body !== undefined) {
      headers.set("Origin", origin)
      headers.set("Content-Type", "application/json")
    }
    return new globalThis.Request(`${origin}/api/auth${route}`, {
      headers,
      method: body === undefined ? "GET" : "POST",
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: "error",
      signal: request.signal
    })
  }
}

type ProviderCall = (route: string, body?: object) => Promise<Response>

async function deviceMembers(call: ProviderCall) {
  const reply = await call(providerRoute.list)
  if (reply.status !== 200 || reply.headers.has("Location")) {
    return Option.none()
  }
  const members = decodeMembers(await reply.json())
  return Option.map(members, (rows) =>
    Array.filter(rows, ({ user, session }) => user.id === session.userId)
  )
}

async function confirmMutation(
  reply: Response,
  check: (body: unknown) => boolean
) {
  if (reply.status >= 400 && reply.status < 500) {
    return failed(reply.status)
  }
  if (
    reply.status !== 200 ||
    reply.headers.has("Location") ||
    !check(await reply.json())
  ) {
    return failed(500)
  }

  const headers = new Headers(jsonHeaders)
  for (const cookie of reply.headers.getSetCookie()) {
    headers.append("Set-Cookie", cookie)
  }
  return Response.json({ confirmed: true }, { headers })
}

const statusConfirmed = Schema.is(
  Schema.Struct({ status: Schema.Literal(true) })
)
const successConfirmed = Schema.is(
  Schema.Struct({ success: Schema.Literal(true) })
)

const isActivated = (target: ActiveIdentity) => (data: unknown) =>
  Option.exists(
    decodeCurrent(data),
    ({ session, user }) =>
      session.id === target.session.id &&
      session.userId === user.id &&
      user.id === target.user.id
  )

async function removeUnlistedCurrent(
  call: ProviderCall,
  current: ActiveIdentity,
  members: readonly ActiveIdentity[]
) {
  const next = Array.head(members)
  if (Option.isNone(next)) {
    return confirmMutation(
      await call(providerRoute.signOut, {}),
      successConfirmed
    )
  }

  // Better Auth can log in beyond its remembered-device cap. Stage a native switch,
  // but send its cookies only after the original authenticated session is revoked.
  const replacement = await confirmMutation(
    await call(providerRoute.switch, {
      sessionToken: next.value.session.token
    }),
    isActivated(next.value)
  )
  if (!replacement.ok) {
    return replacement
  }

  const revoked = await confirmMutation(
    await call(providerRoute.revokeCurrent, { token: current.session.token }),
    statusConfirmed
  )
  return revoked.ok ? replacement : revoked
}

async function runOperation(
  call: ProviderCall,
  operation: Operation,
  current: ActiveIdentity,
  request: globalThis.Request,
  verifyCurrentEmail: boolean,
  otpLength: number,
  emailSchema: typeof ProviderEmail
): Promise<Response> {
  if (operation === "read") {
    const members = await deviceMembers(call)
    if (Option.isNone(members)) {
      return failed(500)
    }
    return Response.json(
      {
        profile: profileFor(
          current.user,
          request.headers.get("X-Display-Username") === "1"
        ),
        sessions: [
          sessionRow(current, true),
          ...Array.map(
            Array.filter(
              members.value,
              ({ session }) => session.id !== current.session.id
            ),
            (row) => sessionRow(row, false)
          )
        ]
      },
      { headers: jsonHeaders }
    )
  }

  const input = await readInput(request)
  if ("status" in input) {
    return failed(input.status)
  }

  switch (operation) {
    case "profile": {
      const body = profileBody(input.value)
      if (
        Option.isNone(body) ||
        Array.isReadonlyArrayEmpty(Object.keys(body.value))
      ) {
        return failed(400)
      }
      const { name, image } = body.value
      if (typeof image === "string" && !(await canDecodeAvatar(image))) {
        return failed(400)
      }

      return confirmMutation(
        await call(providerRoute.profile, {
          ...body.value,
          ...(name === undefined ? {} : { name: name.trim() })
        }),
        statusConfirmed
      )
    }
    case "emailRequest": {
      if (verifyCurrentEmail && !Schema.is(emailSchema)(current.user.email)) {
        return failed(403)
      }
      const body = verifyCurrentEmail
        ? confirmEmailBody(otpLength, emailSchema)(input.value)
        : requestEmailBody(emailSchema)(input.value)
      return Option.isNone(body)
        ? failed(400)
        : confirmMutation(
            await call(providerRoute.emailRequest, body.value),
            successConfirmed
          )
    }
    case "emailConfirm": {
      const body = confirmEmailBody(otpLength, emailSchema)(input.value)
      return Option.isNone(body)
        ? failed(400)
        : confirmMutation(
            await call(providerRoute.emailConfirm, body.value),
            successConfirmed
          )
    }
    case "switch":
    case "remove": {
      const body = sessionBody(input.value)
      if (Option.isNone(body)) {
        return failed(400)
      }
      const members = await deviceMembers(call)
      if (Option.isNone(members)) {
        return failed(500)
      }
      const target = Array.findFirst(
        members.value,
        ({ session }) => session.id === body.value.sessionId
      )
      if (Option.isNone(target)) {
        return operation === "remove" &&
          body.value.sessionId === current.session.id
          ? removeUnlistedCurrent(call, current, members.value)
          : failed(404)
      }

      const reply = await call(providerRoute[operation], {
        sessionToken: target.value.session.token
      })
      return confirmMutation(
        reply,
        operation === "remove" ? statusConfirmed : isActivated(target.value)
      )
    }
    default: {
      return failed(500)
    }
  }
}

export async function handleFixtureAccountSettings(
  request: globalThis.Request,
  {
    requestOrigin,
    authOrigin,
    target,
    verifyCurrentEmail = false,
    otpLength = 6,
    emailPolicy = "fixture",
    provider
  }: {
    readonly requestOrigin: string
    readonly authOrigin: string
    readonly target: string | undefined
    readonly verifyCurrentEmail?: boolean
    readonly otpLength?: number | undefined
    readonly emailPolicy?: "fixture" | "better-auth"
    readonly provider: Provider
  }
) {
  const url = new globalThis.URL(request.url)
  const operation = identifyOperation(url.pathname, request.method)
  if (
    Option.isNone(operation) ||
    target !== url.pathname ||
    url.href !== `${url.origin}${url.pathname}`
  ) {
    return failed(404)
  }

  const source = request.headers.get("Origin")
  const fetchSite = request.headers.get("Sec-Fetch-Site")
  // The dev proxy targets the bound backend, but the browser and provider use the public origin.
  if (
    url.origin !== requestOrigin ||
    (source !== null && source !== authOrigin) ||
    (operation.value !== "read" && source !== authOrigin) ||
    fetchSite === "cross-site" ||
    fetchSite === "same-site"
  ) {
    return failed(403)
  }

  try {
    const session = decodeCurrent(await provider.readSession(request.headers))
    if (
      Option.isNone(session) ||
      session.value.session.userId !== session.value.user.id
    ) {
      return failed(401)
    }

    const toProvider = providerRequest(request, authOrigin)
    return await runOperation(
      (route, body) => provider.dispatch(toProvider(route, body)),
      operation.value,
      session.value,
      request,
      verifyCurrentEmail,
      otpLength,
      emailPolicy === "better-auth" ? ProviderEmail : FixtureEmail
    )
  } catch {
    return failed(500)
  }
}
