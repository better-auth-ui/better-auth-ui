import { Array } from "effect"
import { expect, it, vi } from "vitest"
import { handleFixturePasswordRecoveryLinkConfirmation } from "../server/fixture-password-recovery-link-confirmation"

const origin = "https://fixture.example.test"
const path = "/api/auth/reset-password"
const destination = `${origin}${path}`
const canonicalTarget = { target: path }
const authCookiePrefix = "better-auth-effect-example"
const input = {
  token: "  synthetic:value  ",
  newPassword: globalThis.String.raw` fixture "replacement" \ string `
}
const body = JSON.stringify(input)
const jsonHeaders = { Origin: origin, "Content-Type": "application/json" }

function request(init: RequestInit = {}, url = destination) {
  return new globalThis.Request(url, {
    method: "POST",
    body,
    headers: jsonHeaders,
    ...init
  })
}

function witness(
  reply: () => Response | Promise<Response> = () =>
    Response.json({ status: true })
) {
  let calls = 0
  let expectedDispatch = false
  return {
    get calls() {
      return calls
    },
    get expectedDispatch() {
      return expectedDispatch
    },
    run: (
      incoming: globalThis.Request,
      { target }: { target: string | undefined } = canonicalTarget
    ) =>
      handleFixturePasswordRecoveryLinkConfirmation(incoming, target, {
        origin,
        authCookiePrefix,
        async dispatch(outgoing) {
          calls++
          const text = await outgoing.text()
          const wire = JSON.parse(text) as unknown
          expectedDispatch =
            outgoing.url === destination &&
            outgoing.method === "POST" &&
            outgoing.redirect === "error" &&
            outgoing.headers.get("Origin") === origin &&
            outgoing.headers.get("Content-Type") === "application/json" &&
            [...outgoing.headers].length === 2 &&
            typeof wire === "object" &&
            wire !== null &&
            Object.keys(wire).length === 2 &&
            "token" in wire &&
            wire.token === input.token &&
            "newPassword" in wire &&
            wire.newPassword === input.newPassword
          return reply()
        }
      })
  }
}

async function expectPublic(reply: Response, status: number) {
  expect(reply.status).toBe(status)
  expect([...reply.headers]).toStrictEqual([
    ["cache-control", "no-store"],
    ["content-type", "application/json"],
    ["referrer-policy", "no-referrer"]
  ])
  expect(
    Object.is(
      await reply.text(),
      status === 200
        ? '{"status":true}'
        : '{"error":"Password recovery not confirmed"}'
    )
  ).toBe(true)
}

it("forwards only the original two values and projects a private acknowledgement", async () => {
  const probe = witness(() =>
    Response.json({ status: true }, { headers: { "X-Fixture": "sample" } })
  )
  await expectPublic(
    await probe.run(
      request({
        headers: {
          ...jsonHeaders,
          "Content-Type": "Application/JSON; charset=utf-8",
          Cookie: "preference=example",
          "X-Fixture": "sample"
        }
      })
    ),
    200
  )
  expect(probe.calls).toBe(1)
  expect(probe.expectedDispatch).toBe(true)
})

it("requires the canonical original target and POST without URL decorations", async () => {
  const probe = witness()
  for (const [incoming, target] of [
    [request({ method: "GET", body: null }), path],
    [request(), undefined],
    [request(), `${path}/`],
    [request({}, `${destination}?source=fixture`), path]
  ] as const) {
    await expectPublic(await probe.run(incoming, { target }), 404)
    expect(probe.calls).toBe(0)
  }
})

it("requires the configured origin and rejects presented authentication", async () => {
  const probe = witness()
  for (const headers of [
    { "Content-Type": "application/json" },
    { ...jsonHeaders, Origin: "https://other.example.test" },
    { ...jsonHeaders, "Sec-Fetch-Site": "cross-site" },
    { ...jsonHeaders, Authorization: "" },
    { ...jsonHeaders, Cookie: `${authCookiePrefix}.session_token=synthetic` }
  ] satisfies HeadersInit[]) {
    await expectPublic(await probe.run(request({ headers })), 403)
    expect(probe.calls).toBe(0)
  }
  await expectPublic(
    await probe.run(request({}, `https://other.example.test${path}`)),
    403
  )
  expect(probe.calls).toBe(0)
})

it("requires only the two nonempty string fields and a JSON media type", async () => {
  const probe = witness()
  for (const invalid of [
    request({ body: null }),
    request({ body: "{" }),
    request({ headers: { ...jsonHeaders, "Content-Type": "text/plain" } }),
    ...Array.map(
      [
        [input],
        null,
        { newPassword: input.newPassword },
        { token: input.token },
        { ...input, token: 1 },
        { ...input, token: " " },
        { ...input, newPassword: null },
        { ...input, newPassword: "" },
        { ...input, extra: true }
      ],
      (value) => request({ body: JSON.stringify(value) })
    )
  ]) {
    await expectPublic(await probe.run(invalid), 400)
    expect(probe.calls).toBe(0)
  }
})

it("rejects duplicate input fields before any dispatch", async () => {
  const probe = witness()
  const duplicate = `{"token":"synthetic", "tok\\u0065n":"synthetic", "newPassword":"synthetic"}`
  await expectPublic(await probe.run(request({ body: duplicate })), 400)
  expect(probe.calls).toBe(0)
})

it("rejects duplicate fields in a provider acknowledgement", async () => {
  const probe = witness(
    () =>
      new Response('{"status":true,"status":true}', { headers: jsonHeaders })
  )
  await expectPublic(await probe.run(request()), 500)
  expect(probe.calls).toBe(1)
})

it("rejects malformed UTF-8 instead of replacing bytes inside a value", async () => {
  const probe = witness()
  const bytes = new TextEncoder().encode(body)
  const offset = bytes.indexOf(0x73)
  if (offset === -1) throw new Error("Missing synthetic byte position")
  bytes[offset] = 0xff
  await expectPublic(await probe.run(request({ body: bytes })), 400)
  expect(probe.calls).toBe(0)
})

const pad = (text: string) => text.padEnd(4096, " ")

it("accepts bodies at the read limit and denies larger ingress and reply bodies", async () => {
  const exact = witness(
    () => new Response(pad('{"status":true}'), { headers: jsonHeaders })
  )
  await expectPublic(await exact.run(request({ body: pad(body) })), 200)
  expect(exact.calls).toBe(1)
  expect(exact.expectedDispatch).toBe(true)

  const tooLarge = witness(
    () => new Response(`${pad('{"status":true}')} `, { headers: jsonHeaders })
  )
  await expectPublic(
    await tooLarge.run(request({ body: `${pad(body)} ` })),
    413
  )
  expect(tooLarge.calls).toBe(0)
  await expectPublic(await tooLarge.run(request()), 500)
  expect(tooLarge.calls).toBe(1)
})

it.each(["request", "reply"] as const)(
  "bounds an unfinished %s body",
  async (side) => {
    vi.useFakeTimers()
    try {
      let canceled = false
      const stream = new ReadableStream<Uint8Array>({
        cancel() {
          canceled = true
        }
      })
      const init: RequestInit & { duplex: "half" } = {
        body: stream,
        duplex: "half"
      }
      const probe = witness(
        () => new Response(stream, { headers: jsonHeaders })
      )
      const pending = probe.run(side === "request" ? request(init) : request())
      await vi.advanceTimersByTimeAsync(2000)
      await expectPublic(await pending, side === "request" ? 408 : 500)
      expect(probe.calls).toBe(side === "request" ? 0 : 1)
      expect(canceled).toBe(true)
      expect(stream.locked).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  }
)

it.each([
  { upstream: 429, expected: 429, pending: true },
  { upstream: 422, expected: 400, pending: false },
  { upstream: 200, expected: 500, pending: true }
])(
  "discards ineligible reply $upstream without waiting for cleanup",
  async ({ upstream, expected, pending }) => {
    let cancels = 0
    let passedReason = false
    const stream = new ReadableStream<Uint8Array>({
      cancel(reason: unknown) {
        cancels++
        passedReason = reason !== undefined
        return pending
          ? Promise.withResolvers<undefined>().promise
          : Promise.reject(new Error("Synthetic cancellation failure"))
      }
    })
    const probe = witness(
      () =>
        new Response(stream, {
          status: upstream,
          headers:
            upstream === 200 ? { ...jsonHeaders, Location: "/" } : jsonHeaders
        })
    )
    await expectPublic(await probe.run(request()), expected)
    expect(probe.calls).toBe(1)
    expect(cancels).toBe(1)
    expect(passedReason).toBe(false)
  }
)

it("maps unconfirmed provider replies and failures without a retry", async () => {
  const cases = [
    [() => Response.json({ status: false }, { status: 422 }), 400],
    [() => Response.json({ status: false }, { status: 429 }), 429],
    [() => Response.json({ status: false }), 500],
    [() => Response.json({ status: true, message: "Synthetic" }), 500],
    [
      () => Response.json({ status: true }, { headers: { Location: "/" } }),
      500
    ],
    [
      () =>
        Response.json(
          { status: true },
          { headers: { "Set-Cookie": "synthetic" } }
        ),
      500
    ],
    [() => Response.json({ status: true }, { status: 503 }), 500],
    [() => new Response('{"status":true}'), 500],
    [() => new Response("{", { headers: jsonHeaders }), 500],
    [() => Promise.reject(new Error("Synthetic dispatch failure")), 500]
  ] as const
  for (const [respond, expected] of cases) {
    const probe = witness(respond)
    await expectPublic(await probe.run(request()), expected)
    expect(probe.calls).toBe(1)
  }
})
