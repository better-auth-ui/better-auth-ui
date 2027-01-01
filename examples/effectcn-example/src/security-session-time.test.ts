import { Array, Effect } from "effect"
import { TestClock } from "effect/testing"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { expect, test } from "vitest"
import { securityViewLayer } from "./components/auth/settings/security-live-layer"
import { ActiveSessions } from "./components/auth/settings/security/active-sessions"
import { ReadSecuritySessions } from "./components/auth/settings/security/commands"

const now = Date.parse("2026-06-01T12:00:00.000Z")
const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" })
const createdBefore = (seconds: number) =>
  new Date(now - seconds * 1000).toISOString()

const privateAgentDetail = "SyntheticPrivateAgentDetail"
const session = (sessionId: string, createdAt: string, current = false) => ({
  sessionId,
  current,
  createdAt,
  expiresAt: "2026-06-07T12:00:00.000Z",
  userAgent: `Chrome/1.0 (Linux) ${privateAgentDetail}`
})
const current = session("current", "2026-05-01T12:00:00.000Z", true)

const sessionLayer = (sessions: readonly ReturnType<typeof session>[]) =>
  securityViewLayer({
    fetch: (path, init) => {
      expect(path).toBe("/api/auth/security-settings/sessions")
      expect(init.body).toBeUndefined()
      return Promise.resolve(Response.json({ sessions }))
    }
  })

const projected = (id: string, createdLabel: string, isCurrent = false) => ({
  id,
  current: isCurrent,
  createdLabel,
  browser: "Chrome",
  os: "Linux",
  mobile: false
})

test("the public session read formats elapsed time with the shadcn unit thresholds", async () => {
  const cases = [
    [-30, 0, "second"],
    [0.999, 0, "second"],
    [1, -1, "second"],
    [59.999, -59, "second"],
    [60, -1, "minute"],
    [3599, -59, "minute"],
    [3600, -1, "hour"],
    [86_399, -23, "hour"],
    [86_400, -1, "day"],
    [604_799, -6, "day"],
    [604_800, -1, "week"],
    [2_591_999, -4, "week"],
    [2_592_000, -1, "month"],
    [31_535_999, -12, "month"],
    [31_536_000, -1, "year"],
    [70_000_000, -2, "year"]
  ] as const
  const invalid = [
    "",
    "2026-05-01",
    "2026-05-01Tbad-data",
    "2026-02-30T12:00:00.000Z"
  ]
  const recent = session("offset", "2026-06-01T12:59:00+01:00")
  const result = await Effect.runPromise(
    Effect.gen(function* () {
      yield* TestClock.setTime(now)
      return yield* ReadSecuritySessions.make().effect
    }).pipe(
      Effect.provide(
        sessionLayer([
          current,
          ...Array.map(cases, ([age]) =>
            session(`age-${age}`.replace(".", "-"), createdBefore(age))
          ),
          recent,
          ...Array.map(invalid, (date, index) =>
            session(`invalid-${index}`, date)
          )
        ])
      ),
      Effect.provide(TestClock.layer())
    )
  )

  expect(result).toStrictEqual({
    _tag: "Loaded",
    sessions: [
      projected("current", "2026-05-01", true),
      ...Array.map(cases, ([age, amount, unit]) =>
        projected(
          `age-${age}`.replace(".", "-"),
          formatter.format(amount, unit)
        )
      ),
      projected("offset", formatter.format(-1, "minute")),
      ...Array.map(invalid, (_, index) =>
        projected(`invalid-${index}`, "Unknown date")
      )
    ]
  })
})

test("the live Active Sessions view keeps the current badge and capitalizes only displayed age labels", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* TestClock.setTime(now)
        const play = yield* HtmlPlay.make(ActiveSessions, {})
        yield* play
          .expect(Locator.text("Current session", { exact: true }))
          .toExist()
        yield* play
          .expect(Locator.text(formatter.format(-1, "day"), { exact: true }))
          .toHaveAttribute(
            "class",
            "line-clamp-2 text-sm leading-normal text-muted-foreground capitalize"
          )
        yield* play
          .expect(Locator.text("Unknown date", { exact: true }))
          .toExist()
        yield* play
          .expect(Locator.text("2026-05-01", { exact: true }))
          .toBeAbsent()
        yield* play
          .expect(Locator.text(formatter.format(-1, "month"), { exact: true }))
          .toBeAbsent()
        expect(play.root.all(Locator.text(privateAgentDetail))).toStrictEqual(
          []
        )
      }).pipe(
        Effect.provide(
          sessionLayer([
            current,
            session("yesterday", createdBefore(86_400)),
            session("unknown", "invalid")
          ])
        ),
        Effect.provide(TestHost.layer()),
        Effect.provide(TestClock.layer())
      )
    )
  ))
