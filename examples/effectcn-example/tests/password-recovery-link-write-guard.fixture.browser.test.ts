import { Array } from "effect"
import { createLocalAccountIssuer } from "@better-auth/core/db"
import type { DBAdapter } from "@better-auth/core/db/adapter"
import { APIError } from "better-auth/api"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { getMigrations } from "better-auth/db/migration"
import { DatabaseSync } from "node:sqlite"

import { createFixturePasswordRecoveryLinkWriteGuard } from "../server/fixture-password-recovery-link-write-guard"

let database: DatabaseSync
beforeEach(async () => {
  database = new DatabaseSync(":memory:")
  await (await getMigrations({ database })).runMigrations()
})
afterEach(() => {
  database.close()
})

const completion = { path: "/reset-password", method: "POST" }
const otp = { path: "/email-otp/reset-password", method: "POST" }
const patch = { password: "synthetic-write" }
const selector = [
  { field: "userId", value: "fixture-user" },
  { field: "providerId", value: "credential" },
  { field: "issuer", value: createLocalAccountIssuer("credential") },
  { field: "accountId", value: "fixture-user" }
]
const write: Parameters<DBAdapter["updateMany"]>[0] = {
  model: "account",
  where: selector,
  update: patch
}
const constrained = {
  ...write,
  where: [
    ...selector,
    { field: "password", operator: "ne", value: null },
    { field: "password", operator: "ne", value: "" }
  ]
}
const enrollment = {
  model: "account",
  data: { providerId: "credential" },
  select: ["id"]
}
const adjustment = { ...write, increment: { counter: 1 } }
const row = { id: "fake" }

type MockCall<T, R> = (input: T) => Promise<R>

const returnRow = () => Promise.resolve(row)
const returnTwo = () => Promise.resolve(2)

type ExistingCredential = "set" | "null" | "empty"

type RequestContext = { readonly path: string; readonly method: string }

function fakeAdapter(existing: ExistingCredential = "set") {
  const writes = vi.fn<() => void>()
  const updateMany = vi.fn<DBAdapter["updateMany"]>((input) => {
    if (
      existing !== "set" &&
      Array.some(
        input.where,
        ({ field, operator, value }) =>
          field === "password" &&
          operator === "ne" &&
          value === (existing === "null" ? null : "")
      )
    ) {
      return Promise.resolve(0)
    }

    writes()
    return Promise.resolve(1)
  })
  const create = vi.fn<MockCall<typeof enrollment, typeof row>>(returnRow)
  const update = vi.fn<MockCall<typeof write, typeof row>>(returnRow)
  const incrementOne = vi.fn<MockCall<typeof adjustment, typeof row>>(returnRow)
  const remove = vi.fn<MockCall<typeof write, undefined>>(() =>
    Promise.resolve(undefined)
  )
  const deleteMany = vi.fn<MockCall<typeof write, number>>(returnTwo)
  const consumeOne = vi.fn<MockCall<typeof write, typeof row>>(returnRow)
  const findOne = vi.fn<DBAdapter["findOne"]>()
  const findMany = vi.fn<DBAdapter["findMany"]>()
  const adapter = {
    updateMany,
    create,
    update,
    incrementOne,
    delete: remove,
    deleteMany,
    consumeOne,
    findOne,
    findMany
  }
  return { ...adapter, adapter, writes }
}

function harness({
  context = completion,
  existing
}: {
  readonly context?: RequestContext
  readonly existing?: ExistingCredential
} = {}) {
  const fake = fakeAdapter(existing)
  const current = vi.fn<() => RequestContext | undefined>(() => context)
  const guard = createFixturePasswordRecoveryLinkWriteGuard(current)
  return {
    ...fake,
    ...guard,
    current,
    adapter: guard.wrapAdapter(fake.adapter as unknown as DBAdapter, database)
  }
}

async function expectDenial(run: () => Promise<unknown>) {
  const result = await run().catch((error: unknown) => error)
  expect(result).toBeInstanceOf(APIError)
  expect(result).toMatchObject({ status: "BAD_REQUEST", statusCode: 400 })
  expect((result as APIError).body).toStrictEqual({
    message: "Password recovery not confirmed"
  })
  expect((result as Error & { cause?: unknown }).cause).toBeUndefined()
}

it("permits exactly one constrained existing credential write per scope", async () => {
  const h = harness()
  await h.runScoped(async () => {
    expect(await h.adapter.updateMany(write)).toBe(1)
    await expectDenial(() => h.adapter.updateMany(write))
  })
  expect(h.updateMany).toHaveBeenCalledExactlyOnceWith(constrained)
  expect(h.updateMany.mock.calls[0]?.[0].update).toBe(patch)
  expect(h.writes).toHaveBeenCalledTimes(1)
  expect(h.create).not.toHaveBeenCalled()
  expect(h.findOne).not.toHaveBeenCalled()
  expect(h.findMany).not.toHaveBeenCalled()
})

it("rejects completion writes without a scope and a scoped write with the wrong context", async () => {
  const unscoped = harness()
  await expectDenial(() => unscoped.adapter.updateMany(write))
  await expectDenial(() => unscoped.adapter.create(enrollment))
  expect(unscoped.updateMany).not.toHaveBeenCalled()
  expect(unscoped.create).not.toHaveBeenCalled()

  unscoped.current.mockReturnValue(otp)
  const attempt = () =>
    unscoped.runScoped(() => unscoped.adapter.updateMany(write))
  await expectDenial(attempt)
  unscoped.current.mockReturnValue(undefined)
  await expectDenial(attempt)
  unscoped.current.mockReturnValue({ ...completion, method: "GET" })
  await expectDenial(attempt)
  expect(unscoped.updateMany).not.toHaveBeenCalled()
  expect(unscoped.writes).not.toHaveBeenCalled()
})

it("denies enrollment and unsupported account mutations before delegation", async () => {
  const h = harness()
  await h.runScoped(async () => {
    await expectDenial(() => h.adapter.create(enrollment))
    await expectDenial(() => h.adapter.update(write))
    await expectDenial(() => h.adapter.incrementOne(adjustment))
    await expectDenial(() => h.adapter.delete(write))
    await expectDenial(() => h.adapter.deleteMany(write))
    await expectDenial(() => h.adapter.consumeOne(write))
  })
  expect(h.create).not.toHaveBeenCalled()
  expect(h.update).not.toHaveBeenCalled()
  expect(h.incrementOne).not.toHaveBeenCalled()
  expect(h.delete).not.toHaveBeenCalled()
  expect(h.deleteMany).not.toHaveBeenCalled()
  expect(h.consumeOne).not.toHaveBeenCalled()
  expect(h.updateMany).not.toHaveBeenCalled()
  expect(h.writes).not.toHaveBeenCalled()
})

const changeClause = ({
  field,
  value
}: {
  readonly field: string
  readonly value: string
}) => ({
  ...write,
  where: Array.map(selector, (clause) =>
    clause.field === field ? { field, value } : clause
  )
})

const rejectedWrites: [string, typeof write][] = [
  ["partial selector", { ...write, where: selector.slice(0, -1) }],
  [
    "different user",
    changeClause({ field: "accountId", value: "different-user" })
  ],
  ["different provider", changeClause({ field: "providerId", value: "other" })],
  [
    "missing issuer",
    {
      ...write,
      where: Array.filter(selector, ({ field }) => field !== "issuer")
    }
  ],
  ["wrong issuer", changeClause({ field: "issuer", value: "other" })],
  [
    "unsupported issuer",
    { ...write, where: [...selector, { field: "issuer", value: "other" }] }
  ],
  [
    "broadened selector",
    {
      ...write,
      where: [
        ...selector.slice(0, -1),
        { field: "accountId", value: "fixture-user", connector: "OR" }
      ]
    }
  ],
  ["additional patch", { ...write, update: { ...patch, userId: "another" } }]
]

it.each(rejectedWrites)("denies a %s", async (_name, input) => {
  const h = harness()
  await expectDenial(() => h.runScoped(() => h.adapter.updateMany(input)))
  expect(h.updateMany).not.toHaveBeenCalled()
  expect(h.writes).not.toHaveBeenCalled()
})

it.each(["null", "empty"] as const)(
  "denies when an existing credential is %s",
  async (existing) => {
    const h = harness({ existing })
    await expectDenial(() => h.runScoped(() => h.adapter.updateMany(write)))
    expect(h.updateMany).toHaveBeenCalledExactlyOnceWith(constrained)
    expect(h.writes).not.toHaveBeenCalled()
    expect(h.create).not.toHaveBeenCalled()
    expect(h.findOne).not.toHaveBeenCalled()
    expect(h.findMany).not.toHaveBeenCalled()
  }
)

it("denies an unexpected delegated count without falling back or retrying", async () => {
  const h = harness()
  h.updateMany.mockResolvedValueOnce(2)
  await h.runScoped(async () => {
    await expectDenial(() => h.adapter.updateMany(write))
    await expectDenial(() => h.adapter.updateMany(write))
  })
  expect(h.updateMany).toHaveBeenCalledExactlyOnceWith(constrained)
  expect(h.create).not.toHaveBeenCalled()
})

it.each(["throw", "reject"])("sanitizes a delegate %s", async (mode) => {
  const h = harness()
  const failure = new Error("synthetic delegate failure", {
    cause: new Error("synthetic cause")
  })
  if (mode === "throw") {
    h.updateMany.mockImplementationOnce(() => {
      throw failure
    })
  } else {
    h.updateMany.mockRejectedValueOnce(failure)
  }

  const attempt = () => h.adapter.updateMany(write)

  await h.runScoped(async () => {
    await expectDenial(attempt)
    await expectDenial(attempt)
  })
  expect(h.updateMany).toHaveBeenCalledExactlyOnceWith(constrained)
  expect(h.writes).not.toHaveBeenCalled()
  expect(h.create).not.toHaveBeenCalled()
})

it.each([undefined, otp])(
  "preserves non-completion delegate exceptions with context %j",
  async (context) => {
    const h = harness({ context: otp })
    h.current.mockReturnValue(context)
    const failure = new Error("synthetic delegate failure")
    h.updateMany.mockImplementationOnce(() => {
      throw failure
    })
    h.updateMany.mockRejectedValueOnce(failure)

    expect(() => h.adapter.updateMany(write)).toThrow(
      expect.toSatisfy((error: unknown) => error === failure)
    )
    await expect(h.adapter.updateMany(write)).rejects.toBe(failure)
    expect(h.updateMany).toHaveBeenCalledTimes(2)
    expect(h.updateMany.mock.calls[0]?.[0]).toBe(write)
    expect(h.updateMany.mock.calls[1]?.[0]).toBe(write)
  }
)

it.each([undefined, otp])(
  "preserves non-completion adapter calls with context %j",
  async (context) => {
    const h = harness({ context: otp })
    h.current.mockReturnValue(context)
    h.updateMany.mockResolvedValueOnce(3)
    expect(await h.adapter.updateMany(write)).toBe(3)
    expect(await h.adapter.create(enrollment)).toBe(row)
    expect(await h.adapter.update(write)).toBe(row)
    expect(await h.adapter.incrementOne(adjustment)).toBe(row)
    const removed = h.adapter.delete(write)
    expect(removed).toBe(h.delete.mock.results[0]?.value)
    await removed
    expect(await h.adapter.deleteMany(write)).toBe(2)
    expect(await h.adapter.consumeOne(write)).toBe(row)
    expect(h.updateMany.mock.calls[0]?.[0]).toBe(write)
    expect(h.create.mock.calls[0]?.[0]).toBe(enrollment)
    expect(h.update.mock.calls[0]?.[0]).toBe(write)
    expect(h.incrementOne.mock.calls[0]?.[0]).toBe(adjustment)
    expect(h.delete.mock.calls[0]?.[0]).toBe(write)
    expect(h.deleteMany.mock.calls[0]?.[0]).toBe(write)
    expect(h.consumeOne.mock.calls[0]?.[0]).toBe(write)
  }
)

it("isolates concurrent calls and revokes an unused scope in detached work", async () => {
  const h = harness()
  const release = Promise.withResolvers<undefined>()
  const after = Promise.withResolvers<undefined>()
  const pending = h.runScoped(async () => {
    await release.promise
    return { detached: after.promise.then(() => h.adapter.updateMany(write)) }
  })
  await expectDenial(() => h.adapter.updateMany(write))
  expect(await h.runScoped(() => h.adapter.updateMany(write))).toBe(1)
  release.resolve(undefined)
  const result = await pending
  await expectDenial(() => h.adapter.updateMany(write))
  const rejected = expectDenial(() => result.detached)
  after.resolve(undefined)
  await rejected
  expect(h.writes).toHaveBeenCalledTimes(1)
})

it("delegates transactions and applies the same guard to the transaction adapter", async () => {
  const root = fakeAdapter()
  const child = fakeAdapter()
  type Work<R> = (adapter: typeof child.adapter) => Promise<R>
  const transaction = vi.fn<<R>(run: Work<R>) => Promise<R>>((run) =>
    run(child.adapter)
  )
  const guard = createFixturePasswordRecoveryLinkWriteGuard(() => completion)
  const fake = { ...root.adapter, transaction }
  const adapter = guard.wrapAdapter(fake as unknown as DBAdapter, database)
  const count = await guard.runScoped(() =>
    adapter.transaction(async (trx) => {
      const updated = await trx.updateMany(write)
      await expectDenial(() => adapter.updateMany(write))
      return updated
    })
  )
  expect(count).toBe(1)
  expect(transaction).toHaveBeenCalledTimes(1)
  expect(transaction.mock.contexts[0]).toBe(fake)
  expect(root.updateMany).not.toHaveBeenCalled()
  expect(child.updateMany).toHaveBeenCalledExactlyOnceWith(constrained)
})
