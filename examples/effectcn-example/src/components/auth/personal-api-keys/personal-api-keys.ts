import { Effect, Schema } from "effect"
import { Command } from "effect/ui"
import {
  KeyPage,
  KeySort,
  personalApiKeyNameLimit,
  personalApiKeysPath
} from "./contract"
import { PersonalKeyReadDenied, type PersonalApiKeyAdapter } from "./client"
import { postPersonalKey } from "./create-and-reveal"
import {
  Def,
  Message,
  type Model,
  Mutation,
  type MutationResult,
  Operation,
  PageRead,
  displayedKey,
  ready
} from "./definition"
import { makePersonalKeyView } from "./view"

export function makeReadPersonalKeyPage(adapter?: PersonalApiKeyAdapter) {
  const decodePage = Schema.decodeUnknownSync(KeyPage)
  return Command.make(
    "ReadPersonalApiKeyPage",
    {
      args: {
        pageIndex: Schema.Number,
        sort: KeySort,
        configId: Schema.optionalKey(Schema.String)
      }
    },
    ({ pageIndex, sort, configId }) =>
      Effect.tryPromise({
        try: async (signal): Promise<typeof PageRead.Type> => {
          if (adapter) {
            const page = await adapter.list(pageIndex, sort, signal, configId)
            return PageRead.Loaded({ page: decodePage(page) })
          }
          const query = new URLSearchParams({ page: String(pageIndex), sort })
          const response = await fetch(`${personalApiKeysPath}?${query}`, {
            credentials: "same-origin",
            cache: "no-store",
            redirect: "error",
            signal
          })
          if (response.status === 401) return PageRead.SignedOut()
          if (!response.ok) return PageRead.Failed()
          return PageRead.Loaded({ page: decodePage(await response.json()) })
        },
        catch: (error) => error instanceof PersonalKeyReadDenied
      }).pipe(
        Effect.orElseSucceed((denied) =>
          denied ? PageRead.SignedOut() : PageRead.Failed()
        )
      )
  )
}

function initialModel(configId?: string): typeof Model.Type {
  return {
    ...(configId === undefined ? {} : { configId }),
    pageIndex: 0,
    sort: "createdAt:desc",
    read: PageRead.Loading(),
    operation: Operation.Ready(),
    error: "",
    feedback: ""
  }
}

/** Presentation only: no command, issuance mount or transition can start a request. */
export function makePendingApiKeys(adapter?: PersonalApiKeyAdapter) {
  return Def.make({
    init: () => initialModel(adapter?.configurations?.[0]?.id),
    update: ($) => $.model,
    view: makePersonalKeyView(adapter, true)
  })
}

const scope = (configId?: string) =>
  configId === undefined ? {} : { configId }

export function makePersonalApiKeys(adapter?: PersonalApiKeyAdapter) {
  const ReadPage = makeReadPersonalKeyPage(adapter)
  const MutateKey = Command.make(
    "MutatePersonalApiKey",
    {
      args: { mutation: Mutation, configId: Schema.optionalKey(Schema.String) }
    },
    ({ mutation, configId }) =>
      Effect.tryPromise({
        try: async (signal): Promise<typeof MutationResult.Type> => {
          if (adapter) {
            const confirmed = Mutation.is("Rename")(mutation)
              ? await adapter.rename(
                  mutation.id,
                  mutation.name,
                  signal,
                  configId
                )
              : await adapter.remove(mutation.id, signal, configId)
            return confirmed ? "confirmed" : "failed"
          }
          const body = Mutation.is("Rename")(mutation)
            ? { action: "rename", id: mutation.id, name: mutation.name }
            : { action: "delete", id: mutation.id }
          const response = await postPersonalKey(body, signal)
          if (response.status === 401) return "signed-out"
          if (!response.ok) return "failed"
          const result: unknown = await response.json()
          return result !== null &&
            typeof result === "object" &&
            "confirmed" in result &&
            result.confirmed === true
            ? "confirmed"
            : "failed"
        },
        catch: (error) => error instanceof PersonalKeyReadDenied
      }).pipe(
        Effect.orElseSucceed((denied): typeof MutationResult.Type =>
          denied ? "signed-out" : "failed"
        )
      )
  )

  const initial = adapter?.configurations?.[0]?.id
  const readPage = (
    pageIndex: number,
    sort: typeof KeySort.Type,
    configId?: string
  ) =>
    ReadPage.make({ pageIndex, sort, ...scope(configId) }).pipe(
      Command.map((result) => Message.SettledPage({ result }))
    )
  const mutate = (mutation: typeof Mutation.Type, configId?: string) =>
    MutateKey.make({ mutation, ...scope(configId) }).pipe(
      Command.map((result) => Message.SettledMutation({ result }))
    )

  const init = Def.init(($) =>
    $.set(initialModel(initial)).run(readPage(0, "createdAt:desc", initial))
  )

  const update = Def.update({
    SettledPage: ($, { result }) => {
      const { pageIndex, sort } = $.model
      if (
        PageRead.is("Loaded")(result) &&
        result.page.rows.length === 0 &&
        pageIndex > 0
      ) {
        const next = pageIndex - 1
        return $.evolve({ pageIndex: next }).run(
          readPage(next, sort, $.model.configId)
        )
      }
      return $.evolve({ read: result })
    },

    RetriedRead: ($) =>
      PageRead.is("Failed")($.model.read)
        ? $.evolve({ read: PageRead.Loading() }).run(
            readPage($.model.pageIndex, $.model.sort, $.model.configId)
          )
        : $.model,

    ChangedConfiguration: ($, { configId }) => {
      if (
        !(
          Operation.is("Ready")($.model.operation) ||
          Operation.is("Creating")($.model.operation)
        ) ||
        PageRead.is("Loading")($.model.read) ||
        PageRead.is("SignedOut")($.model.read) ||
        configId === $.model.configId ||
        !adapter?.configurations?.some((choice) => choice.id === configId)
      )
        return $.model
      return $.evolve({
        configId,
        pageIndex: 0,
        read: PageRead.Loading(),
        error: "",
        feedback: ""
      }).run(readPage(0, $.model.sort, configId))
    },

    ChangedSort: ($, { sort }) =>
      ready($.model) && sort !== $.model.sort
        ? $.evolve({
            sort,
            pageIndex: 0,
            read: PageRead.Loading(),
            feedback: ""
          }).run(readPage(0, sort, $.model.configId))
        : $.model,

    ChangedPage: ($, { direction }) => {
      const { pageIndex, read, sort } = $.model
      if (!ready($.model) || !PageRead.is("Loaded")(read)) return $.model
      const allowed = direction === "next" ? read.page.hasNext : pageIndex > 0
      if (!allowed) return $.model
      const next = pageIndex + (direction === "next" ? 1 : -1)
      return $.evolve({
        pageIndex: next,
        read: PageRead.Loading(),
        feedback: ""
      }).run(readPage(next, sort, $.model.configId))
    },

    OpenedCreate: ($) =>
      !$.props.hideCreate && ready($.model)
        ? $.evolve({ operation: Operation.Creating(), error: "", feedback: "" })
        : $.model,

    ProgressedIssuance: ($, { status }) => {
      const { operation, sort } = $.model
      if (status === "started" && Operation.is("Creating")(operation))
        return $.evolve({ operation: Operation.Issuing(), error: "" })
      if (!Operation.is("Issuing")(operation)) return $.model
      if (status === "signed-out")
        return $.evolve({
          operation: Operation.Ready(),
          read: PageRead.SignedOut()
        })
      if (status === "created")
        return $.evolve({
          operation: Operation.Ready(),
          read: PageRead.Loading(),
          pageIndex: 0,
          feedback: "API key created."
        }).run(readPage(0, sort, $.model.configId))
      return $.evolve({
        operation: Operation.Creating(),
        error: "Could not confirm API key creation."
      })
    },

    OpenedEdit: ($, { id }) => {
      if ($.props.hideUpdate) return $.model
      const row = displayedKey($.model, id)
      return ready($.model) && row
        ? $.evolve({
            operation: Operation.Editing({ row }),
            error: "",
            feedback: ""
          })
        : $.model
    },

    OpenedDelete: ($, { id }) => {
      if ($.props.hideDelete) return $.model
      const row = displayedKey($.model, id)
      return ready($.model) && row
        ? $.evolve({
            operation: Operation.ConfirmingDeletion({ row }),
            error: "",
            feedback: ""
          })
        : $.model
    },

    DismissedDialog: ($) => {
      const { _tag } = $.model.operation
      return _tag === "Creating" ||
        _tag === "Editing" ||
        _tag === "ConfirmingDeletion"
        ? $.evolve({ operation: Operation.Ready(), error: "" })
        : $.model
    },

    SubmittedRename: ($, { name }) => {
      const { operation } = $.model
      if ($.props.hideUpdate || !Operation.is("Editing")(operation))
        return $.model
      const trimmed = name.trim()
      if (!trimmed || trimmed.length > personalApiKeyNameLimit) {
        return $.evolve({
          error: `Enter a name with 1–${personalApiKeyNameLimit} characters.`
        })
      }
      return $.evolve({
        operation: Operation.Renaming({ row: operation.row }),
        error: ""
      }).run(
        mutate(
          Mutation.Rename({ id: operation.row.id, name: trimmed }),
          $.model.configId
        )
      )
    },

    ConfirmedDeletion: ($) => {
      const { operation } = $.model
      if ($.props.hideDelete || !Operation.is("ConfirmingDeletion")(operation))
        return $.model
      return $.evolve({
        operation: Operation.Deleting({ row: operation.row }),
        error: ""
      }).run(
        mutate(Mutation.Delete({ id: operation.row.id }), $.model.configId)
      )
    },

    SettledMutation: ($, { result }) => {
      const { operation, pageIndex, sort } = $.model
      if (
        !Operation.is("Renaming")(operation) &&
        !Operation.is("Deleting")(operation)
      )
        return $.model
      const deleting = Operation.is("Deleting")(operation)
      if (result === "signed-out")
        return $.evolve({
          operation: Operation.Ready(),
          read: PageRead.SignedOut()
        })
      if (result === "failed")
        return $.evolve({
          operation: deleting
            ? Operation.ConfirmingDeletion({ row: operation.row })
            : Operation.Editing({ row: operation.row }),
          error: deleting
            ? "Could not confirm API key deletion."
            : "Could not confirm the name change."
        })
      return $.evolve({
        operation: Operation.Ready(),
        read: PageRead.Loading(),
        feedback: deleting ? "API key deleted." : "API key renamed."
      }).run(readPage(pageIndex, sort, $.model.configId))
    }
  })

  return Def.make({ init, update, view: makePersonalKeyView(adapter) })
}

export const PersonalApiKeys = makePersonalApiKeys()
