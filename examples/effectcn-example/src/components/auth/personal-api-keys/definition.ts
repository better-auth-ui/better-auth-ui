import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { KeyPage, KeyRow, KeySort } from "./contract"

export const PageRead = UiSchema.TaggedEnum({
  Loading: {},
  Loaded: { page: KeyPage },
  Failed: {},
  SignedOut: {}
})
export const Operation = UiSchema.TaggedEnum({
  Ready: {},
  Creating: {},
  Issuing: {},
  Editing: { row: KeyRow },
  Renaming: { row: KeyRow },
  ConfirmingDeletion: { row: KeyRow },
  Deleting: { row: KeyRow }
})
export const Mutation = UiSchema.TaggedEnum({
  Rename: { id: Schema.String, name: Schema.String },
  Delete: { id: Schema.String }
})
export const MutationResult = Schema.Literals([
  "confirmed",
  "failed",
  "signed-out"
])
const IssueStatus = Schema.Literals([
  "started",
  "created",
  "failed",
  "signed-out"
])
const Direction = Schema.Literals(["previous", "next"])
export const Message = UiSchema.TaggedEnum({
  SettledPage: { result: PageRead },
  RetriedRead: {},
  ChangedConfiguration: { configId: Schema.String },
  ChangedSort: { sort: KeySort },
  ChangedPage: { direction: Direction },
  OpenedCreate: {},
  ProgressedIssuance: { status: IssueStatus },
  OpenedEdit: { id: Schema.String },
  OpenedDelete: { id: Schema.String },
  DismissedDialog: {},
  SubmittedRename: { name: Schema.String },
  ConfirmedDeletion: {},
  SettledMutation: { result: MutationResult }
})
export const Model = Schema.Struct({
  configId: Schema.optionalKey(Schema.String),
  pageIndex: Schema.Number,
  sort: KeySort,
  read: PageRead,
  operation: Operation,
  error: Schema.String,
  feedback: Schema.String
})
export const ActionProps = Schema.Struct({
  hideCreate: Schema.optionalKey(Schema.Boolean),
  hideDelete: Schema.optionalKey(Schema.Boolean),
  hideUpdate: Schema.optionalKey(Schema.Boolean)
})

export const Def = Html.component({
  name: "PersonalApiKeys",
  props: Schema.Struct({
    ...ActionProps.fields,
    className: Schema.optionalKey(Schema.String)
  }),
  model: Model,
  message: Message,
  restore: false
})

export const ready = (model: typeof Model.Type) =>
  PageRead.is("Loaded")(model.read) && Operation.is("Ready")(model.operation)
export const displayedKey = (model: typeof Model.Type, id: string) =>
  PageRead.is("Loaded")(model.read)
    ? model.read.page.rows.find((row) => row.id === id)
    : undefined
