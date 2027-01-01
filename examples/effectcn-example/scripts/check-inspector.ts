import { Array, Clock, Effect } from "effect"
import type { Component } from "effect/ui"
import assert from "node:assert/strict"
import { setTimeout as delay } from "node:timers/promises"
import { chromium } from "playwright"
import type { SignIn } from "../src/components/auth/sign-in"

type SignInPhase = Component.Model<typeof SignIn>["phase"]["_tag"]

const endpoint = "http://127.0.0.1:4781/mcp"
const headers = new Headers({
  "content-type": "application/json",
  accept: "application/json, text/event-stream"
})

function isRecord(value: unknown): value is globalThis.Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    !globalThis.Array.isArray(value)
  )
}

function record(value: unknown): globalThis.Record<string, unknown> {
  assert.ok(isRecord(value), "expected MCP object")
  return value
}

function rows(value: unknown) {
  const result = record(value)["result"]
  assert.ok(globalThis.Array.isArray(result), "expected MCP result rows")
  return Array.map(result, (entry: unknown) => record(entry))
}

let id = 0

async function rpc({
  method,
  params,
  timeoutMs = 4000
}: {
  readonly method: string
  readonly params: object
  readonly timeoutMs?: number | undefined
}) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
    signal: AbortSignal.timeout(timeoutMs)
  })
  assert.ok(
    response.ok,
    `${method}: HTTP ${globalThis.String(response.status)}`
  )
  const value: unknown = await response.json()
  const frame = record(value)
  assert.ok(frame["error"] === undefined, "MCP request failed")
  return [record(frame["result"]), response.headers] as const
}

const [hello, transport] = await rpc({
  method: "initialize",
  params: {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "effectcn-example-check", version: "1" }
  }
})
const binding = transport.get("mcp-session-id")
const version = hello["protocolVersion"]
assert.ok(binding && typeof version === "string")
headers.set("mcp-session-id", binding)
headers.set("mcp-protocol-version", version)

async function call(
  name: string,
  {
    args = {},
    timeoutMs
  }: {
    readonly args?: object
    readonly timeoutMs?: number
  } = {}
): Promise<unknown> {
  const [frame] = await rpc({
    method: "tools/call",
    params: { name, arguments: args },
    timeoutMs
  })
  const content = frame["content"]
  assert.ok(globalThis.Array.isArray(content))
  const text = record(content[0])["text"]
  assert.ok(typeof text === "string")
  const payload: unknown = frame["isError"] === true ? text : JSON.parse(text)
  return payload
}

const browser = await chromium.launch(
  process.env["CHROMIUM_PATH"]
    ? { executablePath: process.env["CHROMIUM_PATH"] }
    : {}
)
try {
  const existingSessions = new Set(
    Array.map(rows(await call("list_sessions")), (row) => row["session"])
  )
  const page = await browser.newPage()
  const connected = page.waitForEvent("websocket", {
    predicate: (socket) => socket.url().startsWith("ws://127.0.0.1:4781/"),
    timeout: 10_000
  })
  await page.goto("http://127.0.0.1:3100/auth/sign-in")
  await connected
  await page
    .frameLocator("iframe")
    .getByRole("button", { name: "Open the Effect UI inspector" })
    .waitFor({ timeout: 5000 })
  const email = "synthetic@example.test"
  const password = "wrong-synthetic-password"
  await page.getByLabel("Username", { exact: true }).fill(email)
  await page.getByLabel("Password", { exact: true }).fill(password)
  const browsers = Array.filter(
    rows(await call("list_sessions")),
    (row) =>
      row["connected"] === true &&
      row["host"] === "browser" &&
      !existingSessions.has(row["session"])
  )
  // The inspector frame can register its own browser session. Select the app
  // by its component, not by the total number of connected browsers.
  const signIns = []
  for (const browserSession of browsers) {
    const session = browserSession["session"]
    assert.ok(typeof session === "string")
    for (const instance of rows(
      await call("list_instances", { args: { session } })
    )) {
      if (instance["name"] === "SignIn" || instance["component"] === "SignIn") {
        signIns.push({ session, selected: instance })
      }
    }
  }
  assert.equal(signIns.length, 1, "Expected exactly one SignIn instance")
  const match = signIns[0]
  assert.ok(match)
  const { session, selected } = match
  const instance = selected["instance"] ?? selected["id"]
  assert.ok(typeof instance === "number")
  const dispatch = await call("dispatch", {
    args: { session, instance, messages: [null] }
  })
  assert.ok(typeof dispatch === "string")
  assert.match(dispatch, /^Dispatch is off\./u)

  // MCP reconstructs the latest log batch it has received, not the live DOM.
  const waitForPhase = async (expected: SignInPhase) => {
    const deadline = Effect.runSync(Clock.monotonicTimeNanos) + 2_000_000_000n
    for (;;) {
      const nanosLeft = deadline - Effect.runSync(Clock.monotonicTimeNanos)
      const remaining = Math.floor(globalThis.Number(nanosLeft) / 1_000_000)
      assert.ok(remaining > 0, `MCP did not observe SignIn phase ${expected}`)
      const snapshot = record(
        await call("get_state", {
          args: { session, instance, path: ["model", "phase"] },
          timeoutMs: remaining
        })
      )
      const phase = snapshot["result"]
      if (isRecord(phase) && phase["_tag"] === expected) {
        return snapshot
      }

      await delay(Math.min(25, remaining))
    }
  }
  const ready = await waitForPhase("Editing")
  const gate = Promise.withResolvers<undefined>()
  const requestStarted = Promise.withResolvers<undefined>()
  await page.route("**/api/auth/sign-in/email", async (route) => {
    requestStarted.resolve(undefined)
    await gate.promise
    await route.continue()
  })
  const submit = page.getByRole("button", { name: "Sign In" })
  const { pending, response } = await (async () => {
    try {
      await submit.click()
      await requestStarted.promise
      assert.equal(await submit.isDisabled(), true)
      const snapshot = await waitForPhase("Pending")
      return {
        pending: snapshot,
        response: page.waitForResponse((value) =>
          value.url().endsWith("/api/auth/sign-in/email")
        )
      }
    } finally {
      gate.resolve(undefined)
    }
  })()
  assert.equal((await response).status(), 401)
  await page.getByRole("alert").getByText("Invalid email or password").waitFor()
  const after = await waitForPhase("Editing")
  assert.equal(await submit.isDisabled(), false)

  const entries = await call("list_entries", {
    args: { session, instance, filter: "all", limit: 30 }
  })
  const wire = JSON.stringify({ ready, pending, after, entries })
  for (const value of [email, password, "set-cookie"])
    assert.equal(wire.includes(value), false)
  for (const token of ["Submitted", "Rejected", "auth/SignInEmail"])
    assert.ok(wire.includes(token), `missing ${token}`)
  console.info(
    JSON.stringify({
      session,
      instance,
      dispatchEnabled: false,
      modelStates: ["idle", "pending", "idle"],
      events: ["Submitted", "auth/SignInEmail", "Rejected"],
      browser: {
        disabledWhilePending: true,
        response: 401,
        errorVisible: true
      },
      credentialsInTrace: false
    })
  )
} finally {
  await browser.close()
}
