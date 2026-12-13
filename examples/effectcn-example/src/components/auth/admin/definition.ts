import { Redacted, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Action, Entries } from "./actions"
import { Table, Page, Inspector } from "./runtime"

export const Form = Schema.Redacted(Entries)
export const Message = UiSchema.TaggedEnum({
  BoundPropsChanged: {},
  OpenedContribution: { key: Schema.String },
  Filtered: { entries: Form },
  SearchSettled: { version: Schema.Int },
  Sorted: { column: Schema.Literals(["name", "createdAt"]) },
  Paged: { page: Schema.Int },
  SettledPage: { version: Schema.Int, result: Page },
  Selected: { id: Schema.String },
  SettledDetail: { version: Schema.Int, id: Schema.String, result: Inspector },
  RequestedCopy: {},
  SettledCopy: { version: Schema.Int, ok: Schema.Boolean },
  Closed: {},
  MoreChanged: { open: Schema.Boolean },
  OpenedSessions: {},
  OpenedOverview: {},
  OpenedAction: {
    action: Action,
    sessionId: Schema.optionalKey(Schema.String)
  },
  CancelledAction: {},
  OpenedCreate: {},
  CancelledCreate: {},
  SettledCreate: { request: Schema.Int, ok: Schema.Boolean },
  Submitted: { entries: Form, action: Action },
  SettledAction: {
    action: Action,
    version: Schema.Int,
    id: Schema.String,
    ok: Schema.Boolean
  },
  Retried: {}
})
export const Model = Schema.Struct({
  create: Schema.Literals(["closed", "open", "pending", "failed"]),
  createRequest: Schema.Int,
  moreOpen: Schema.Boolean,
  scopeKey: Schema.String,
  refreshing: Schema.Boolean,
  contribution: Schema.String,
  version: Schema.Int,
  table: Schema.Redacted(Table),
  page: Page,
  index: Schema.Int,
  id: Schema.String,
  detail: Inspector,
  sessions: Schema.Boolean,
  action: Schema.NullOr(Action),
  sessionId: Schema.String,
  pending: Schema.Boolean,
  copied: Schema.Boolean,
  error: Schema.Boolean
})
export const SelectionCallback = Schema.declare(
  (value): value is (id: string | undefined) => void =>
    typeof value === "function"
)
export const AdminUsersPropsSchema = Schema.Struct({
  className: Schema.optionalKey(Schema.String),
  scopeKey: Schema.optionalKey(Schema.String),
  selectedUserId: Schema.optionalKey(Schema.String),
  onSelectedUserIdChange: Schema.optionalKey(SelectionCallback)
})
export type AdminUsersProps = typeof AdminUsersPropsSchema.Type
export const Def = Html.component({
  name: "AdminUsers",
  props: AdminUsersPropsSchema,
  message: Message,
  restore: false,
  model: Model
})
export const button = Def.fragment(
  (h, label: string, message: typeof Message.Type, disabled?: boolean) =>
    h.button
      .attr("type", "button")
      .class("rounded-md border px-3 py-1.5 text-sm disabled:opacity-50")
      .disabled(disabled ?? false)
      .on("click", message)
      .children(label)
)
export const formMessage = (
  entries: readonly (readonly [string, string])[],
  action: typeof Action.Type
) => Message.Submitted({ entries: Redacted.make(entries), action })
