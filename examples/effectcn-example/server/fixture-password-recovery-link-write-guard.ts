import { createLocalAccountIssuer } from "@better-auth/core/db"
import type {
  DBAdapter,
  DBTransactionAdapter,
  Where
} from "@better-auth/core/db/adapter"
import { APIError } from "better-auth/api"
import { Array, Option } from "effect"
import { AsyncLocalStorage } from "node:async_hooks"
import { DatabaseSync } from "node:sqlite"

type Endpoint = { path?: string | undefined; method?: string | undefined }

type Scope = { active: boolean; attempted: boolean }

type UpdateMany = Parameters<DBAdapter["updateMany"]>[0]

export const linkRecoveryCompletionProviderPath = "/reset-password"

const credentialIssuer = createLocalAccountIssuer("credential")

const denied = () =>
  new APIError("BAD_REQUEST", { message: "Password recovery not confirmed" })

function constrainedSelector(where: Where[]): Option.Option<Where[]> {
  const maybeUserClause = Array.findFirst(
    where,
    ({ field }) => field === "userId"
  )
  if (Option.isNone(maybeUserClause)) {
    return Option.none()
  }
  const userId = maybeUserClause.value.value
  if (typeof userId !== "string" || userId.length === 0) {
    return Option.none()
  }

  // Pinned provider's internal updatePassword selector. Rebuild that exact
  // conjunction rather than forwarding arbitrary selector metadata.
  const tuple = [
    { field: "userId", value: userId },
    { field: "providerId", value: "credential" },
    { field: "issuer", value: credentialIssuer },
    { field: "accountId", value: userId }
  ]
  if (
    where.length !== tuple.length ||
    !Array.every(tuple, ({ field, value }) =>
      Array.some(
        where,
        (clause) =>
          clause.field === field &&
          clause.value === value &&
          (clause.operator === undefined || clause.operator === "eq") &&
          (clause.connector === undefined || clause.connector === "AND") &&
          (clause.mode === undefined || clause.mode === "sensitive")
      )
    )
  ) {
    return Option.none()
  }

  return Option.some([
    ...tuple,
    { field: "password", operator: "ne", value: null },
    { field: "password", operator: "ne", value: "" }
  ])
}

function reflectBoundMember(target: object, key: PropertyKey): unknown {
  const value: unknown = Reflect.get(target, key)
  return typeof value === "function" ? value.bind(target) : value
}

const ambiguous = (owner: "OLD.value" | "OLD.userId") => `NOT (
      SELECT COUNT(*) = 1 AND COUNT(NULLIF(password, '')) = 1
        AND COUNT(*) FILTER (WHERE issuer = fixture_credential_issuer()) = 1
      FROM main.account
      WHERE userId = ${owner} AND accountId = ${owner} AND providerId = 'credential'
    )`

/** Unmounted guard. The context reader must be trusted provider state, not request data. */
export function createFixturePasswordRecoveryLinkWriteGuard(
  currentEndpoint: () => Endpoint | undefined
) {
  const scopes = new AsyncLocalStorage<Scope>()

  async function runScoped<T>(dispatch: () => Promise<T>): Promise<T> {
    if (scopes.getStore()) {
      throw denied()
    }
    const scope = { active: true, attempted: false }
    try {
      return await scopes.run(scope, dispatch)
    } finally {
      // Async work spawned by dispatch can outlive its returned promise.
      scope.active = false
    }
  }

  function accountContext(model: string) {
    if (model !== "account") {
      return Option.none()
    }
    const scope = scopes.getStore()
    const endpoint = currentEndpoint()
    const isCompletion = endpoint?.path === linkRecoveryCompletionProviderPath
    return scope || isCompletion
      ? Option.some({ scope, endpoint, isCompletion })
      : Option.none()
  }

  function rejectOtherAccountMutation<T extends { model: string }, R>(
    delegate: (input: T) => Promise<R>
  ) {
    return (input: T) =>
      Option.isSome(accountContext(input.model))
        ? Promise.reject(denied())
        : delegate(input)
  }

  async function guardedUpdate(
    adapter: DBTransactionAdapter,
    { input, scope }: { readonly input: UpdateMany; readonly scope: Scope }
  ) {
    const maybeWhere = constrainedSelector(input.where)
    const patch: unknown = input.update
    if (
      Option.isNone(maybeWhere) ||
      !patch ||
      typeof patch !== "object" ||
      Reflect.ownKeys(patch).length !== 1 ||
      !("password" in patch) ||
      !Object.hasOwn(patch, "password") ||
      typeof patch.password !== "string" ||
      patch.password.length === 0
    ) {
      throw denied()
    }

    // Check the previous password's presence in the mutation, not with a read.
    const mutation = { ...input, where: maybeWhere.value }
    scope.attempted = true
    let count: number
    try {
      count = await adapter.updateMany(mutation)
    } catch {
      throw denied()
    }
    if (count !== 1) {
      throw denied()
    }

    return count
  }

  function protect<A extends DBTransactionAdapter>(
    adapter: A,
    transaction?: DBAdapter["transaction"]
  ): A {
    return new Proxy(adapter, {
      get(target, key): unknown {
        if (key === "create") {
          return rejectOtherAccountMutation(target.create.bind(target))
        } else if (key === "update") {
          return rejectOtherAccountMutation(target.update.bind(target))
        } else if (key === "incrementOne") {
          return rejectOtherAccountMutation(target.incrementOne.bind(target))
        } else if (key === "delete") {
          return rejectOtherAccountMutation(target.delete.bind(target))
        } else if (key === "deleteMany") {
          return rejectOtherAccountMutation(target.deleteMany.bind(target))
        } else if (key === "consumeOne") {
          return rejectOtherAccountMutation(target.consumeOne.bind(target))
        } else if (key === "updateMany") {
          return (input: UpdateMany) => {
            const maybeContext = accountContext(input.model)
            if (Option.isNone(maybeContext)) {
              return target.updateMany(input)
            }
            const { scope, endpoint, isCompletion } = maybeContext.value

            // Neither the endpoint alone nor the dispatch scope alone grants
            // authority. A second write cannot use the same scope.
            if (
              !isCompletion ||
              endpoint?.method !== "POST" ||
              !scope?.active ||
              scope.attempted
            ) {
              return Promise.reject(denied())
            }

            return guardedUpdate(target, { input, scope })
          }
        } else if (key === "transaction" && transaction) {
          return transaction
        }
        return reflectBoundMember(target, key)
      }
    })
  }

  function wrapAdapter(adapter: DBAdapter, database: unknown): DBAdapter {
    if (!(database instanceof DatabaseSync) || database.location() !== null) {
      throw new Error("Link recovery requires a disposable SQLite fixture")
    }
    // The provider consumes verification before revoking sessions and writing
    // the password. Check cardinality inside the first destructive statement,
    // and again at the account write (including standalone adapter calls).
    database.exec(`
      CREATE TEMP TRIGGER fixture_link_before_consume BEFORE DELETE ON main.verification
      WHEN fixture_link_completion() AND (OLD.identifier NOT GLOB 'reset-password:*' OR ${ambiguous("OLD.value")})
      BEGIN SELECT RAISE(IGNORE); END;
      CREATE TEMP TRIGGER fixture_link_before_write BEFORE UPDATE OF password ON main.account
      WHEN fixture_link_completion() AND ${ambiguous("OLD.userId")}
      BEGIN SELECT RAISE(IGNORE); END;
    `)
    database.function("fixture_credential_issuer", () => credentialIssuer)
    database.function("fixture_link_completion", () =>
      scopes.getStore()?.active ? 1 : 0
    )
    return protect(adapter, (run) =>
      adapter.transaction((trx) => run(protect(trx)))
    )
  }

  return {
    runScoped,
    wrapAdapter,
    hasActiveScope: () => scopes.getStore()?.active === true
  }
}
