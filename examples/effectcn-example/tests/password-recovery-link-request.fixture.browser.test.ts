import { Array } from "effect"
import { expect, it, vi } from "vitest"
import { handleFixturePasswordRecoveryLinkRequest } from "../server/fixture-password-recovery-link-request"

const origin = "https://fixture.example.test"
const path = "/api/auth/request-password-reset"
const destination = `${origin}${path}`
const shopOrigin = "https://shop.example.test"
const authCookiePrefix = "better-auth-effect-example"
const input = {
  email: "reader@example.test",
  redirectTo: "/auth/reset-password"
}
const body = JSON.stringify(input)
const jsonHeaders = { Origin: origin, "Content-Type": "application/json" }

function request(init: RequestInit = {}, url = destination) {
  return new globalThis.Request(url, {
    method: "POST",
    headers: jsonHeaders,
    body,
    ...init
  })
}

function streamedRequest(stream: ReadableStream<Uint8Array>) {
  const init: RequestInit & { duplex: "half" } = {
    body: stream,
    duplex: "half"
  }
  return request(init)
}

function witness(reply = () => Response.json({ status: true })) {
  const sent: globalThis.Request[] = []
  return {
    sent,
    run: (incoming: globalThis.Request, target = path) =>
      handleFixturePasswordRecoveryLinkRequest(incoming, target, {
        origin,
        authCookiePrefix,
        dispatch(outgoing) {
          sent.push(outgoing)
          return Promise.resolve(reply())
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
  expect(await reply.text()).toBe(
    status === 200
      ? '{"status":true}'
      : '{"error":"Password recovery not confirmed"}'
  )
}

it("accepts a normalized address and projects only the fixed request and response", async () => {
  const probe = witness(() =>
    Response.json(
      { status: true, message: "Example acknowledgement" },
      { headers: { "X-Fixture": "sample" } }
    )
  )
  await expectPublic(
    await probe.run(
      request({
        headers: {
          ...jsonHeaders,
          "Content-Type": "Application/JSON; charset=utf-8",
          Cookie: "preference=example",
          "Content-Length": "100",
          "X-Fixture": "sample",
          "X-Forwarded-Host": "shop.example.test"
        },
        body: JSON.stringify({ ...input, email: "  READER@EXAMPLE.TEST  " })
      })
    ),
    200
  )
  expect(probe.sent).toHaveLength(1)
  const [outgoing] = probe.sent
  if (!outgoing) throw new Error("Expected one synthetic dispatch")
  expect(outgoing.url).toBe(destination)
  expect(outgoing.method).toBe("POST")
  expect([...outgoing.headers]).toStrictEqual([
    ["content-type", "application/json"],
    ["origin", origin]
  ])
  expect(await outgoing.json()).toStrictEqual(input)
})

it("requires the exact method, original target, and request URL path", async () => {
  const probe = witness()
  for (const [incoming, target] of [
    [request({ method: "GET", body: null }), path],
    [request(), `${path}?`],
    [request(), `${path}/`],
    [request({}, `${destination}?source=fixture`), path],
    [request({}, `${destination}#fixture`), path],
    [request({}, `${destination}/`), path]
  ] as const) {
    await expectPublic(await probe.run(incoming, target), 404)
    expect(probe.sent).toHaveLength(0)
  }
})

it("denies foreign or missing origins, cross-site requests, and presented auth", async () => {
  const probe = witness()
  const denied: HeadersInit[] = [
    { "Content-Type": "application/json" },
    { ...jsonHeaders, Origin: shopOrigin },
    { ...jsonHeaders, "Sec-Fetch-Site": "cross-site" },
    { ...jsonHeaders, Authorization: "" },
    { ...jsonHeaders, Cookie: `${authCookiePrefix}.session_token=example` },
    { ...jsonHeaders, Cookie: `__Secure-${authCookiePrefix}-sample=example` },
    { ...jsonHeaders, Cookie: `__Host-${authCookiePrefix}.sample=example` },
    { ...jsonHeaders, Cookie: "invalid name=example" }
  ]
  for (const headers of denied) {
    await expectPublic(await probe.run(request({ headers })), 403)
    expect(probe.sent).toHaveLength(0)
  }
  await expectPublic(await probe.run(request({}, `${shopOrigin}${path}`)), 403)
  expect(probe.sent).toHaveLength(0)
})

it("requires a recognized JSON body with only the bounded address and fixed reset path", async () => {
  const probe = witness()
  const maximum = `${"a".repeat(64)}@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(56)}.test`
  const tooLong = `a${maximum}`
  for (const incoming of [
    request({ headers: { Origin: origin, "Content-Type": "text/plain" } }),
    request({
      headers: { Origin: origin },
      body: new TextEncoder().encode(body)
    }),
    request({ body: null }),
    request({ body: "{" }),
    ...Array.map(
      [
        null,
        [input],
        { email: input.email },
        { ...input, extra: true },
        { ...input, email: 42 },
        { ...input, email: "not an address" },
        { ...input, email: tooLong },
        { ...input, redirectTo: null },
        { ...input, redirectTo: "/auth/sign-in" },
        { ...input, redirectTo: `${origin}${input.redirectTo}` },
        { ...input, redirectTo: `${input.redirectTo}?from=fixture` }
      ],
      (value) => request({ body: JSON.stringify(value) })
    )
  ]) {
    await expectPublic(await probe.run(incoming), 400)
    expect(probe.sent).toHaveLength(0)
  }
  const atLimit = JSON.stringify({ ...input, email: maximum })
  await expectPublic(await probe.run(request({ body: atLimit })), 200)
  expect(probe.sent).toHaveLength(1)
})

it("rejects unavailable or oversized bodies before dispatch and accepts exactly 4 KiB", async () => {
  const probe = witness()
  const used = request()
  await used.text()
  await expectPublic(await probe.run(used), 400)
  expect(probe.sent).toHaveLength(0)
  const bytes = new TextEncoder().encode(body)
  const sample = (size: number) =>
    streamedRequest(
      new ReadableStream({
        start(controller) {
          controller.enqueue(bytes)
          controller.enqueue(new Uint8Array(size - bytes.length).fill(32))
          controller.close()
        }
      })
    )
  await expectPublic(await probe.run(sample(4097)), 413)
  expect(probe.sent).toHaveLength(0)
  await expectPublic(await probe.run(sample(4096)), 200)
  expect(probe.sent).toHaveLength(1)
})

it("times out an incomplete body without dispatching it", async () => {
  vi.useFakeTimers()
  try {
    const probe = witness()
    const incoming = streamedRequest(new ReadableStream())
    const pending = probe.run(incoming)
    await vi.advanceTimersByTimeAsync(2000)
    await expectPublic(await pending, 408)
    expect(incoming.body?.locked).toBe(false)
    expect(probe.sent).toHaveLength(0)
  } finally {
    vi.useRealTimers()
  }
})

function paddedConfirmation(size: number) {
  const confirmation = new TextEncoder().encode('{"status":true}')
  const bytes = new Uint8Array(size).fill(32)
  bytes.set(confirmation)
  return bytes
}

it("accepts a complete provider confirmation at exactly 4 KiB", async () => {
  const upstream = new Response(paddedConfirmation(4096))
  const probe = witness(() => upstream)
  await expectPublic(await probe.run(request()), 200)
  expect(upstream.body?.locked).toBe(false)
  expect(probe.sent).toHaveLength(1)
})

it("cancels a provider body that exceeds 4 KiB across chunks", async () => {
  const cancel = vi.fn<() => void>()
  const upstream = new Response(
    new ReadableStream<Uint8Array>(
      {
        start(controller) {
          controller.enqueue(paddedConfirmation(4096))
          controller.enqueue(Uint8Array.of(32))
        },
        pull(controller) {
          controller.close()
        },
        cancel
      },
      { highWaterMark: 0 }
    )
  )
  const probe = witness(() => upstream)
  await expectPublic(await probe.run(request()), 500)
  expect(cancel).toHaveBeenCalledTimes(1)
  expect(upstream.body?.locked).toBe(false)
  expect(probe.sent).toHaveLength(1)
})

it("cancels an incomplete provider body at the 2-second read deadline", async () => {
  vi.useFakeTimers()
  try {
    const cancel = vi.fn<() => void>()
    const upstream = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"status":'))
        },
        cancel
      })
    )
    const probe = witness(() => upstream)
    const settled = vi.fn<(reply: Response) => void>()
    const pending = probe.run(request())
    void pending.then(settled)
    await vi.advanceTimersByTimeAsync(1999)
    expect(probe.sent).toHaveLength(1)
    expect(settled).not.toHaveBeenCalled()
    expect(cancel).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(settled).toHaveBeenCalledTimes(1)
    await expectPublic(await pending, 500)
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(upstream.body?.locked).toBe(false)
    expect(probe.sent).toHaveLength(1)
  } finally {
    vi.useRealTimers()
  }
})

it("projects non-confirming provider results generically and never retries", async () => {
  const confirmed = { status: true }
  const cases: [number, () => Response][] = [
    [
      429,
      () =>
        Response.json(
          { error: "Example rate limit" },
          { status: 429, headers: { "Retry-After": "30" } }
        )
    ],
    [400, () => Response.json({ error: "Example rejection" }, { status: 422 })],
    [500, () => Response.json({ error: "Example failure" }, { status: 503 })],
    [500, () => new Response("Incomplete JSON", { status: 200 })],
    [500, () => new Response(null, { status: 204 })],
    [500, () => Response.redirect(`${origin}/auth/sign-in`)],
    [500, () => Response.json(confirmed, { headers: { Location: "/" } })],
    [
      500,
      () =>
        Response.json(
          { status: true },
          { headers: { "Set-Cookie": "preference=example" } }
        )
    ],
    [
      500,
      () => {
        throw new Error("Example dispatch error")
      }
    ]
  ]
  for (const [status, reply] of cases) {
    const probe = witness(reply)
    await expectPublic(await probe.run(request()), status)
    expect(probe.sent).toHaveLength(1)
  }
  const fields = ["action", "redirect", "url", "error"]
  const actions = Array.map(fields, (field) => ({
    status: true,
    [field]: "example"
  }))
  for (const dto of [
    null,
    { status: false },
    { status: "true" },
    { success: true },
    ...actions
  ]) {
    const probe = witness(() => Response.json(dto))
    await expectPublic(await probe.run(request()), 500)
    expect(probe.sent).toHaveLength(1)
  }
})
