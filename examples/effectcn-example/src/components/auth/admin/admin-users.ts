import { adminPlugin } from "@better-auth-ui/core/plugins/admin"
import { DEFAULT_TABLE_SEARCH_DEBOUNCE_MS } from "@better-auth-ui/core"
import { Effect, Redacted, Schema, Stream } from "effect"
import { Command, Subscription } from "effect/ui"
import {
  ReadAdminPage,
  ReadAdminInspector,
  SubmitAdminAction
} from "./commands"
import {
  Def,
  Message,
  SelectionCallback,
  type Model,
  type AdminUsersProps
} from "./definition"
import {
  initialTable,
  Inspector,
  Page,
  inspectorTabs,
  type Config,
  type Table
} from "./runtime"
import { adminUsersView } from "./view"

const read = (
  version: number,
  page: number,
  table: Redacted.Redacted<typeof Table.Type>
) =>
  ReadAdminPage.make({ page, table }).pipe(
    Command.map((result) => Message.SettledPage({ version, result }))
  )
const debounceSearch = Command.make("admin/DebounceSearch", {}, () =>
  Effect.sleep(DEFAULT_TABLE_SEARCH_DEBOUNCE_MS)
)

const copyUserId = Command.make(
  "admin/CopyUserId",
  { args: { id: Schema.String } },
  ({ id }) =>
    Effect.tryPromise({
      try: async () => {
        await navigator.clipboard.writeText(id)
        return true
      },
      catch: () => undefined
    }).pipe(Effect.orElseSucceed(() => false))
)

export type { AdminUsersProps } from "./definition"
const notifySelection = Command.make(
  "admin/SelectionChanged",
  {
    args: {
      callback: Schema.Redacted(SelectionCallback),
      id: Schema.NullOr(Schema.String)
    }
  },
  ({ callback, id }) =>
    Effect.try({
      try: () => {
        Redacted.value(callback)(id ?? undefined)
      },
      catch: () => undefined
    }).pipe(Effect.orElseSucceed(() => undefined))
)
const notify = (callback: typeof SelectionCallback.Type, id: string | null) =>
  notifySelection
    .make({ callback: Redacted.make(callback), id })
    .pipe(Command.asNoop)
const readDetail = (id: string, version: number) =>
  ReadAdminInspector.make({ id }).pipe(
    Command.map((result) => Message.SettledDetail({ version, id, result }))
  )
const duringRefresh = (model: typeof Model.Type, scope: string | undefined) =>
  scope && model.scopeKey === scope && Page.is("Ready")(model.page)
    ? model.page
    : Page.Loading()
const canCreate = (model: typeof Model.Type, props: AdminUsersProps) =>
  model.scopeKey === (props.scopeKey ?? "") &&
  !model.refreshing &&
  "canCreate" in model.page &&
  model.page.canCreate

const currentTarget = (model: typeof Model.Type, props: AdminUsersProps) =>
  model.scopeKey === (props.scopeKey ?? "") &&
  (!props.onSelectedUserIdChange || model.id === (props.selectedUserId ?? ""))
const reset = {
  moreOpen: false,
  refreshing: false,
  contribution: "",
  copied: false,
  detail: Inspector.Closed(),
  id: "",
  sessions: false,
  action: null,
  sessionId: "",
  pending: false,
  error: false
}
export function makeAdminUsers(config: Config = adminPlugin()) {
  return Def.make({
    init: ($) => {
      const table = Redacted.make(initialTable)
      return $.set({
        ...reset,
        page: Page.Loading(),
        index: 0,
        create: "closed",
        createRequest: 0,
        scopeKey: $.props.scopeKey ?? "",
        table,
        version: 0
      }).run(read(0, 0, table))
    },
    subscriptions: ({ props }) => [
      Subscription.make(
        "admin/BoundProps",
        [
          props.scopeKey ?? "",
          !!props.onSelectedUserIdChange,
          props.selectedUserId ?? ""
        ],
        () => Stream.make(Message.BoundPropsChanged())
      )
    ],
    update: {
      BoundPropsChanged: ($) => {
        const scopeKey = $.props.scopeKey ?? ""
        const version = $.model.version + 1
        if (scopeKey !== $.model.scopeKey) {
          const table = Redacted.make(initialTable)
          return $.evolve({
            ...reset,
            create: "closed",
            scopeKey,
            index: 0,
            table,
            page: Page.Loading(),
            version
          }).run(read(version, 0, table))
        }
        const id = $.props.selectedUserId ?? ""
        if (
          !$.props.onSelectedUserIdChange ||
          id === $.model.id ||
          $.model.refreshing ||
          !Page.is("Ready")($.model.page) ||
          !$.model.page.canGet
        )
          return $
        const next = $.evolve({
          ...reset,
          id,
          version,
          detail: id ? Inspector.Loading() : Inspector.Closed()
        })
        return id ? next.run(readDetail(id, version)) : next
      },
      SettledPage: ($, { version, result }) => {
        if (
          version !== $.model.version ||
          ($.props.scopeKey ?? "") !== $.model.scopeKey
        )
          return $
        const ready = Page.is("Ready")(result)
        const id =
          ($.props.onSelectedUserIdChange
            ? $.props.selectedUserId
            : $.model.id) ?? ""
        const inspect = ready && result.canGet && !!id
        const next = $.evolve({
          ...reset,
          page: result,
          ...(!("canCreate" in result && result.canCreate) && {
            create: "closed" as const
          }),
          index: ready ? result.page : $.model.index,
          ...(inspect && {
            id,
            sessions: $.model.sessions,
            detail: Inspector.Loading()
          })
        })
        return inspect ? next.run(readDetail(id, version)) : next
      },
      Retried: ($) => {
        const version = $.model.version + 1
        return $.evolve({ ...reset, page: Page.Loading(), version }).run(
          read(version, $.model.index, $.model.table)
        )
      },
      Filtered: ($, { entries }) => {
        if ($.model.pending) return $
        const values = new Map(Redacted.value(entries))
        const current = Redacted.value($.model.table)
        const operator = values.get("operator") ?? current.operator
        const status = values.get("status") ?? current.status
        const nextTable = Redacted.make<typeof Table.Type>({
          ...Redacted.value($.model.table),
          search: values.get("search") ?? current.search,
          field:
            (values.get("field") ?? current.field) === "name"
              ? "name"
              : "email",
          operator:
            operator === "starts_with" || operator === "ends_with"
              ? operator
              : "contains",
          status: status === "active" || status === "banned" ? status : "all"
        })
        const version = $.model.version + 1
        return $.evolve({
          ...reset,
          page: duringRefresh($.model, $.props.scopeKey),
          refreshing: true,
          index: 0,
          table: nextTable,
          version
        }).run(
          values.size === 1 && values.has("search")
            ? debounceSearch
                .make()
                .pipe(Command.map(() => Message.SearchSettled({ version })))
            : read(version, 0, nextTable)
        )
      },
      SearchSettled: ($, { version }) =>
        version === $.model.version
          ? $.run(read(version, 0, $.model.table))
          : $,
      Sorted: ($, { column }) => {
        if ($.model.pending) return $
        const current = Redacted.value($.model.table)
        const nextTable = Redacted.make<typeof Table.Type>({
          ...current,
          sort: column,
          direction:
            current.sort === column && current.direction === "asc"
              ? "desc"
              : "asc"
        })
        const version = $.model.version + 1
        return $.evolve({
          ...reset,
          page: duringRefresh($.model, $.props.scopeKey),
          refreshing: true,
          index: 0,
          table: nextTable,
          version
        }).run(read(version, 0, nextTable))
      },
      Paged: ($, { page }) => {
        const current = $.model.page
        if (
          $.model.pending ||
          !Page.is("Ready")(current) ||
          page < 0 ||
          page * config.pageSize >= current.total
        )
          return $
        const version = $.model.version + 1
        return $.evolve({
          ...reset,
          page: duringRefresh($.model, $.props.scopeKey),
          refreshing: true,
          index: page,
          version
        }).run(read(version, page, $.model.table))
      },
      Selected: ($, { id }) => {
        const { page, pending } = $.model
        if (
          pending ||
          $.model.refreshing ||
          $.model.scopeKey !== ($.props.scopeKey ?? "") ||
          !Page.is("Ready")(page) ||
          !page.canGet ||
          !Redacted.value(page.users).some((u) => u.id === id)
        )
          return $
        if ($.props.onSelectedUserIdChange)
          return $.run(notify($.props.onSelectedUserIdChange, id))
        const version = $.model.version + 1
        return $.evolve({
          ...reset,
          id,
          detail: Inspector.Loading(),
          version
        }).run(
          ReadAdminInspector.make({ id }).pipe(
            Command.map((result) =>
              Message.SettledDetail({ version, id, result })
            )
          )
        )
      },
      SettledDetail: ($, { id, version, result }) => {
        if (id !== $.model.id || version !== $.model.version) return $
        const mismatched =
          Inspector.is("Ready")(result) &&
          Redacted.value(result.detail).user.id !== id
        return $.evolve({ detail: mismatched ? Inspector.Failed() : result })
      },
      RequestedCopy: ($) => {
        if (
          !currentTarget($.model, $.props) ||
          !Inspector.is("Ready")($.model.detail)
        )
          return $
        const { version, id } = $.model
        return $.run(
          copyUserId
            .make({ id })
            .pipe(Command.map((ok) => Message.SettledCopy({ version, ok })))
        )
      },
      SettledCopy: ($, { version, ok }) =>
        version === $.model.version ? $.evolve({ copied: ok }) : $,
      Closed: ($) =>
        $.model.pending
          ? $
          : $.props.onSelectedUserIdChange
            ? $.run(notify($.props.onSelectedUserIdChange, null))
            : $.evolve({ ...reset, version: $.model.version + 1 }),
      OpenedSessions: ($) =>
        Inspector.is("Ready")($.model.detail) &&
        Redacted.value($.model.detail.detail).access.sessions
          ? $.evolve({ sessions: true, contribution: "" })
          : $,
      MoreChanged: ($, { open }) =>
        Inspector.is("Ready")($.model.detail) && currentTarget($.model, $.props)
          ? $.evolve({ moreOpen: open })
          : $,
      OpenedOverview: ($) => $.evolve({ sessions: false, contribution: "" }),
      OpenedContribution: ($, { key }) =>
        Inspector.is("Ready")($.model.detail) &&
        inspectorTabs(config).some((t) => t.key === key)
          ? $.evolve({ contribution: key, sessions: false })
          : $,
      OpenedCreate: ($) =>
        canCreate($.model, $.props) &&
        $.model.create === "closed" &&
        !$.model.pending
          ? $.evolve({ create: "open" })
          : $,
      CancelledCreate: ($) =>
        $.model.create === "pending" ? $ : $.evolve({ create: "closed" }),
      SettledCreate: ($, { request, ok }) => {
        if (
          $.model.create !== "pending" ||
          $.model.createRequest !== request ||
          $.model.scopeKey !== ($.props.scopeKey ?? "")
        )
          return $
        if (!ok) return $.evolve({ create: "failed" })
        const version = $.model.version + 1
        return $.evolve({
          create: "closed",
          page: Page.Loading(),
          refreshing: true,
          version
        }).run(read(version, $.model.index, $.model.table))
      },
      OpenedAction: ($, { action, sessionId }) => {
        if (action === "create") return $
        if (
          !currentTarget($.model, $.props) ||
          $.model.pending ||
          $.model.refreshing
        )
          return $
        if (action === "revoke" || action === "unban") {
          const { detail, id, version } = $.model
          if (!Inspector.is("Ready")(detail)) return $
          const target = Redacted.value(detail.detail)
          if (
            target.user.id !== id ||
            (action === "unban" &&
              (!target.user.banned || !target.access.ban)) ||
            (action === "revoke" &&
              (!target.access.revoke ||
                !target.sessions.some((s) => s.id === sessionId)))
          )
            return $
          return $.evolve({ pending: true, error: false }).run(
            SubmitAdminAction.make({
              action,
              id,
              entries: Redacted.make(
                sessionId ? [["sessionId", sessionId]] : []
              )
            }).pipe(
              Command.map((ok) =>
                Message.SettledAction({ action, id, version, ok })
              )
            )
          )
        }
        return $.evolve({
          action,
          moreOpen: false,
          sessionId: sessionId ?? "",
          error: false
        })
      },
      CancelledAction: ($) =>
        $.model.pending ? $ : $.evolve({ action: null, error: false }),
      Submitted: ($, { entries, action }) => {
        if (action === "create") {
          if (
            !canCreate($.model, $.props) ||
            ($.model.create !== "open" && $.model.create !== "failed")
          )
            return $
          const request = $.model.createRequest + 1
          return $.evolve({ create: "pending", createRequest: request }).run(
            SubmitAdminAction.make({ id: "", action, entries }).pipe(
              Command.map((ok) => Message.SettledCreate({ request, ok }))
            )
          )
        }
        const { version, id, pending, sessionId } = $.model
        const inlineProfile =
          action === "profile" &&
          !$.model.action &&
          Inspector.is("Ready")($.model.detail)
        if (
          !currentTarget($.model, $.props) ||
          (action !== $.model.action && !inlineProfile) ||
          pending
        )
          return $
        return $.evolve({ pending: true, error: false }).run(
          SubmitAdminAction.make({
            id,
            action,
            entries: Redacted.make([
              ...Redacted.value(entries),
              ["sessionId", sessionId]
            ])
          }).pipe(
            Command.map((ok) =>
              Message.SettledAction({ action, id, version, ok })
            )
          )
        )
      },
      SettledAction: ($, { action, id, version, ok }) => {
        if (
          version !== $.model.version ||
          id !== $.model.id ||
          !$.model.pending
        )
          return $
        if (!ok) return $.evolve({ pending: false, error: true })
        const close =
          action === "profile" ||
          action === "remove" ||
          action === "impersonate"
        const next = $.evolve({
          ...reset,
          page: Page.Loading(),
          version: version + 1,
          ...(!close && { id, sessions: $.model.sessions })
        }).run(read(version + 1, $.model.index, $.model.table))
        return close && id && $.props.onSelectedUserIdChange
          ? next.run(notify($.props.onSelectedUserIdChange, null))
          : next
      }
    },
    view: adminUsersView(config)
  })
}
export const AdminUsers = makeAdminUsers()
