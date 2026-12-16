// oxlint-disable eslint/no-underscore-dangle -- Effect UI discriminants use _tag.
import {
  passkeyLocalization,
  type PasskeyLocalization
} from "@better-auth-ui/effect-ui"
import { Record, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { card, cardContent } from "../../ui/card"
import { rowSkeleton } from "../settings/security/presentation"
import {
  attachmentField,
  List,
  ManagePasskey,
  Operation,
  ReadPasskeys,
  Result,
  Row,
  signInToSecurity
} from "./client"

const Dialog = UiSchema.TaggedEnum({
  Closed: {},
  Add: { empty: Schema.Boolean },
  Rename: { row: Row },
  Delete: { row: Row },
  Reauthenticate: {}
})
const Message = UiSchema.TaggedEnum({
  SettledList: { list: List },
  RequestedRetry: {},
  OpenedAdd: { empty: Schema.Boolean },
  WrappedTab: { reverse: Schema.Boolean },
  FocusedControl: {},
  OpenedRename: { id: Schema.String },
  OpenedDelete: { id: Schema.String },
  DismissedDialog: {},
  SubmittedName: { name: Schema.String },
  ConfirmedDeletion: {},
  RequestedReauthentication: {},
  SettledOperation: { result: Result }
})
const Model = Schema.Struct({
  list: List,
  dialog: Dialog,
  pending: Schema.Boolean,
  error: Schema.String
})

const focused = () => Message.FocusedControl()

const Def = Html.component({
  name: "Passkeys",
  props: Schema.Struct({
    className: Schema.optionalKey(Schema.String),
    ...attachmentField,
    localization: Schema.optional(
      Schema.Struct(Record.map(passkeyLocalization, () => Schema.String))
    )
  }),
  model: Model,
  message: Message,
  restore: false
})

const canOpen = (model: typeof Model.Type) =>
  model.list._tag === "Loaded" && model.dialog._tag === "Closed"
const listedRow = (model: typeof Model.Type, id: string) =>
  model.list._tag === "Loaded"
    ? model.list.rows.find((row) => row.id === id)
    : undefined

const labels = (props: {
  readonly localization?: PasskeyLocalization | undefined
}) => props.localization ?? passkeyLocalization
const dialogStyle =
  "fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] max-w-none overflow-y-auto rounded-xl bg-popover p-4 font-[family-name:var(--passkey-dialog-font,var(--font-sans,inherit))] text-sm text-popover-foreground ring-1 ring-foreground/10 outline-none backdrop:bg-black/10 backdrop:backdrop-blur-xs"
const nameWidth = "w-[min(24rem,calc(100vw-2rem))]"
const deleteWidth = "w-[min(20rem,100vw)] sm:w-96"
const inputStyle =
  "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base font-normal outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:bg-input/50 disabled:opacity-50 md:text-sm dark:bg-input/30"
const fieldStyle = "grid gap-2 text-sm leading-snug font-medium"
const modalControl = "h-8 rounded-lg px-2.5 text-sm"
const nameRef = Html.ref("passkey-dialog-name", "input")
const closeRef = Html.ref("passkey-dialog-close", "button")
const cancelRef = Html.ref("passkey-dialog-cancel", "button")
const confirmRef = Html.ref("passkey-dialog-confirm", "button")
const triggerRef = (key: string) => Html.ref(`passkey-trigger:${key}`, "button")
const addRef = (empty: boolean) => triggerRef(empty ? "empty-add" : "add")
const boundary =
  (reverse: boolean) =>
  ({ key, shift, ctrl, alt, meta }: Html.KeyPayload) =>
    key === "Tab" && shift === reverse && !ctrl && !alt && !meta
      ? Message.WrappedTab({ reverse })
      : undefined
const muted = "text-sm text-muted-foreground"
const rowControl =
  "gap-1 rounded-[8px] text-[0.8rem] leading-[1.42857] shadow-none dark:bg-input/30 dark:hover:bg-input/50 [&_svg]:size-3.5!"
const footer =
  "-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end"
const nameOf = (row: typeof Row.Type, fallback: string) => row.name || fallback

const icon = Def.fragment((h, ...paths: readonly string[]) =>
  h.svg
    .attrs({
      "aria-hidden": "true",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linejoin": "round",
      "stroke-linecap": "round"
    })
    .class("size-4")
    .children(...paths.map((path) => h.path.attr("d", path)))
)
const fingerprint = Def.fragment((h) =>
  icon(
    h,
    "M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4",
    "M14 13.12c0 2.38 0 6.38-1 8.88",
    "M17.29 21.02c.12-.6.43-2.3.5-3.02",
    "M2 12a10 10 0 0 1 18-6",
    "M2 16h.01",
    "M21.8 16c.2-2 .131-5.354 0-6",
    "M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2",
    "M8.65 22c.21-.66.45-1.32.57-2",
    "M9 6.8a6 6 0 0 1 9 5.2v2"
  )
)
const pencilPath =
  "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z M15 5l4 4"

const action = Def.fragment(
  (
    h,
    label: string,
    message: typeof Message.Type,
    disabled?: boolean,
    iconPath?: string
  ) =>
    (Message.is("OpenedRename")(message)
      ? h.button.ref(triggerRef(`rename:${message.id}`))
      : h.button
    )
      .attr("type", "button")
      .class(
        buttonVariants({ variant: "outline", size: "sm", class: rowControl })
      )
      .disabled(disabled ?? false)
      .on("click", message)
      .children(iconPath && icon(h, iconPath), label)
)
const addButton = Def.fragment((h, disabled: boolean, empty: boolean) =>
  h.button
    .ref(addRef(empty))
    .attr("type", "button")
    .class(
      buttonVariants({
        size: "sm",
        class:
          "bg-clip-padding rounded-[min(var(--radius-md),12px)] text-[0.8rem] leading-[1.42857]"
      })
    )
    .disabled(disabled)
    .on("click", Message.OpenedAdd({ empty }))
    .children(labels(h.props).addPasskey)
)
const errorMessage = Def.fragment(
  (h, error: string) =>
    error &&
    h.p.attr("role", "alert").class("text-sm text-destructive").children(error)
)
const cancel = Def.fragment((h, pending: boolean, first = false) =>
  (first
    ? h.button
        .ref(cancelRef)
        .attr("autofocus", "")
        .on("keydown", boundary(true), { preventDefault: true })
    : h.button
  )
    .attr("type", "button")
    .class(buttonVariants({ variant: "outline", class: modalControl }))
    .disabled(pending)
    .on("click", Message.DismissedDialog())
    .children("Cancel")
)
const submit = Def.fragment(
  (h, label: string, pending: boolean, destructive?: boolean) =>
    (destructive
      ? h.button
          .ref(confirmRef)
          .on("keydown", boundary(false), { preventDefault: true })
      : h.button
    )
      .attr("type", "submit")
      .class(
        buttonVariants({
          variant: destructive ? "destructive" : "default",
          class: destructive
            ? `${modalControl} bg-destructive/10 text-destructive hover:bg-destructive/20`
            : modalControl
        })
      )
      .disabled(pending)
      .children(label)
)

const nameDialog = Def.fragment(
  (h, { dialog, pending, error }: typeof Model.Type) => {
    if (dialog._tag !== "Add" && dialog._tag !== "Rename") return undefined
    const add = dialog._tag === "Add"
    const title = add
      ? labels(h.props).addPasskey
      : labels(h.props).renamePasskey
    return h.dialog
      .modal(true)
      .class(dialogStyle, nameWidth)
      .attr("aria-labelledby", h.id("name-dialog-title"))
      .attrs(add ? { "aria-describedby": h.id("name-description") } : {})
      .on("cancel", Message.DismissedDialog(), { preventDefault: true })
      .children(
        h.form
          .class("grid gap-6")
          .on("submit", ({ entries }) =>
            Message.SubmittedName({
              name: entries.find(([key]) => key === "name")?.[1] ?? ""
            })
          )
          .children(
            h.header.class("grid gap-2").children(
              h.h3
                .id(h.id("name-dialog-title"))
                .class(
                  "pr-6 text-base leading-none font-medium",
                  add && "flex items-center gap-2 [&_svg]:size-6"
                )
                .children(add && fingerprint(h), title),
              add &&
                h.p
                  .id(h.id("name-description"))
                  .class(muted)
                  .children(labels(h.props).passkeysDescription)
            ),
            h.label.class(fieldStyle).children(
              labels(h.props).name,
              h.input
                .ref(nameRef)
                .attr("autofocus", "")
                .attrs(add ? {} : { required: "" })
                .on("keydown", boundary(true), { preventDefault: true })
                .class(inputStyle)
                .attr("name", "name")
                .attr("autocomplete", "off")
                .attr("placeholder", add ? "Optional" : "")
                .attr(
                  "value",
                  dialog._tag === "Rename" ? (dialog.row.name ?? "") : ""
                )
                .disabled(pending)
            ),
            errorMessage(h, error),
            h.div
              .class(footer)
              .children(
                cancel(h, pending),
                submit(h, add ? title : "Save changes", pending)
              )
          ),
        h.button
          .ref(closeRef)
          .on("keydown", boundary(false), { preventDefault: true })
          .attr("type", "button")
          .attr("aria-label", "Close")
          .class(
            buttonVariants({
              variant: "ghost",
              size: "icon-sm",
              class: "absolute top-2 right-2"
            })
          )
          .disabled(pending)
          .on("click", Message.DismissedDialog())
          .children(icon(h, "M18 6 6 18 M6 6l12 12"))
      )
  }
)

const deleteDialog = Def.fragment(
  (h, { dialog, pending, error }: typeof Model.Type) => {
    if (dialog._tag !== "Delete") return undefined
    const displayName = nameOf(dialog.row, labels(h.props).passkey)
    return h.dialog
      .modal(true)
      .class(dialogStyle, deleteWidth)
      .attrs({
        role: "alertdialog",
        "aria-labelledby": h.id("delete-title"),
        "aria-describedby": h.id("delete-warning")
      })
      .on("cancel", Message.DismissedDialog(), { preventDefault: true })
      .children(
        h.form
          .class("grid gap-4")
          .on("submit", Message.ConfirmedDeletion())
          .children(
            h.header
              .class(
                "grid place-items-center gap-1.5 text-center sm:grid-cols-[auto_1fr] sm:place-items-start sm:gap-x-4 sm:text-left"
              )
              .children(
                h.span
                  .class(
                    "mb-2 inline-flex size-10 items-center justify-center rounded-md bg-muted sm:row-span-2 [&_svg]:size-6"
                  )
                  .children(fingerprint(h)),
                h.h3
                  .id(h.id("delete-title"))
                  .class("text-base font-medium")
                  .children(labels(h.props).deletePasskeyTitle),
                h.p
                  .id(h.id("delete-warning"))
                  .class(muted, "text-balance sm:col-start-2 md:text-pretty")
                  .children(labels(h.props).deletePasskeyWarning)
              ),
            h.label
              .class(fieldStyle)
              .children(
                displayName,
                h.input
                  .class(inputStyle)
                  .value(displayName)
                  .attr("readonly", "")
                  .disabled(true)
              ),
            errorMessage(h, error),
            h.div
              .class(footer)
              .children(
                cancel(h, pending, true),
                submit(h, labels(h.props).deletePasskeyTitle, pending, true)
              )
          )
      )
  }
)

const reauthenticationDialog = Def.fragment(
  (h, { dialog, pending, error }: typeof Model.Type) => {
    if (dialog._tag !== "Reauthenticate") return undefined
    return h.dialog
      .modal(true)
      .class(dialogStyle, nameWidth)
      .attr("aria-labelledby", h.id("reauth-title"))
      .on("cancel", Message.DismissedDialog(), { preventDefault: true })
      .children(
        h.div.class("grid gap-4").children(
          h.h3
            .id(h.id("reauth-title"))
            .class("font-semibold")
            .children("Sign in again"),
          h.p
            .class(muted)
            .children(
              "For your security, sign in again before adding a passkey."
            ),
          errorMessage(h, error),
          h.div.class(footer).children(
            cancel(h, pending, true),
            h.button
              .ref(confirmRef)
              .attr("type", "button")
              .class(
                buttonVariants({ variant: "outline", class: modalControl })
              )
              .on("keydown", boundary(false), { preventDefault: true })
              .disabled(pending)
              .on("click", Message.RequestedReauthentication())
              .children("Sign in again")
          )
        )
      )
  }
)

const passkeyRow = Def.fragment((h, row: typeof Row.Type, enabled: boolean) => {
  const date = new Date(row.createdAt).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  })
  return h.li
    .key(row.id)
    .class(
      "flex flex-wrap items-center justify-between gap-2.5 border border-transparent px-3 py-2.5"
    )
    .children(
      h.div
        .class("flex min-w-0 items-start gap-2.5")
        .children(
          h.span.class("shrink-0 translate-y-0.5").children(fingerprint(h)),
          h.div
            .class("grid min-w-0 gap-1")
            .children(
              h.p
                .class("break-all text-sm leading-snug font-medium")
                .children(nameOf(row, labels(h.props).passkey)),
              h.time
                .attr("datetime", row.createdAt)
                .class(muted, "leading-[1.75]")
                .children(date)
            )
        ),
      h.div
        .class(
          "flex w-max max-w-[calc(100%+0.75rem)] shrink-0 items-center gap-2 [&_button]:min-w-0 [&_button]:shrink [&_button]:whitespace-normal"
        )
        .children(
          action(
            h,
            labels(h.props).renamePasskey,
            Message.OpenedRename({ id: row.id }),
            !enabled,
            pencilPath
          ),
          h.button
            .ref(triggerRef(`delete:${row.id}`))
            .attr("type", "button")
            .attr(
              "aria-label",
              labels(h.props).deletePasskey.replace("{{name}}", () =>
                nameOf(row, labels(h.props).passkey)
              )
            )
            .class(
              buttonVariants({
                variant: "outline",
                size: "sm",
                class: rowControl
              })
            )
            .disabled(!enabled)
            .on("click", Message.OpenedDelete({ id: row.id }))
            .children(icon(h, "M18 6 6 18 M6 6l12 12"), "Delete")
        )
    )
})

const listContent = Def.fragment((h, model: typeof Model.Type) => {
  const { list } = model
  switch (list._tag) {
    case "Loading": {
      return h.div
        .attr("aria-busy", "true")
        .children(
          h.p.class("sr-only").children("Loading passkeys…"),
          rowSkeleton(h, "passkey")
        )
    }
    case "Failed": {
      return h.div
        .class("grid justify-items-start gap-2 p-4")
        .children(
          errorMessage(h, "Could not load passkeys."),
          action(h, "Try again", Message.RequestedRetry())
        )
    }
    case "SignedOut": {
      return h.div.class("grid justify-items-start gap-2 p-4").children(
        h.p.class(muted).children("Sign in again to manage your passkeys."),
        h.a
          .attr("href", signInToSecurity())
          .class(
            buttonVariants({
              size: "sm",
              class:
                "bg-clip-padding rounded-[min(var(--radius-md),12px)] text-[0.8rem] leading-[1.42857]"
            })
          )
          .children("Sign in again")
      )
    }
    case "Loaded": {
      return list.rows.length > 0
        ? h.ul
            .class("m-0 list-none divide-y p-0")
            .children(
              ...list.rows.map((row) => passkeyRow(h, row, canOpen(model)))
            )
        : h.div
            .class(
              "flex flex-col items-center gap-4 p-6 text-center text-balance"
            )
            .children(
              h.div
                .class("flex max-w-sm flex-col items-center gap-2")
                .children(
                  h.span
                    .class(
                      "mb-2 flex size-8 items-center justify-center rounded-lg bg-muted text-foreground"
                    )
                    .children(fingerprint(h)),
                  h.p
                    .class("font-heading text-sm font-medium tracking-tight")
                    .children(labels(h.props).noPasskeys),
                  h.p
                    .class("text-sm/relaxed text-muted-foreground")
                    .children(labels(h.props).passkeysDescription)
                ),
              addButton(h, !canOpen(model), true)
            )
    }
    default: {
      return undefined
    }
  }
})

const view = Def.view((h, model) =>
  h.section
    .attr("aria-labelledby", h.id("title"))
    .class("grid gap-3", h.props.className)
    .children(
      h.div
        .class("flex flex-wrap items-end justify-between gap-3")
        .children(
          h.h2
            .id(h.id("title"))
            .class("text-sm font-semibold")
            .children(labels(h.props).passkeys),
          addButton(h, !canOpen(model), false)
        ),
      card(h)
        .class("pt-0 pb-0")
        .children(
          cardContent(h).class("pr-0 pl-0").children(listContent(h, model))
        ),
      nameDialog(h, model),
      deleteDialog(h, model),
      reauthenticationDialog(h, model)
    )
)

export function makePasskeys(commands: {
  readonly list: Pick<typeof ReadPasskeys, "make">
  readonly manage: Pick<typeof ManagePasskey, "make">
  readonly failureMessage?: string
}) {
  const read = commands.list
    .make()
    .pipe(Command.map((list) => Message.SettledList({ list })))
  const manage = (operation: typeof Operation.Type) =>
    commands.manage
      .make({ operation })
      .pipe(Command.map((result) => Message.SettledOperation({ result })))
  const init = Def.init(($) =>
    $.set({
      list: List.Loading(),
      dialog: Dialog.Closed(),
      pending: false,
      error: ""
    }).run(read)
  )

  const update = Def.update({
    SettledList: ($, { list }) => $.evolve({ list }),
    RequestedRetry: ($) =>
      $.model.list._tag === "Failed"
        ? $.evolve({ list: List.Loading() }).run(read)
        : $.model,
    OpenedAdd: ($, { empty }) =>
      canOpen($.model)
        ? $.evolve({ dialog: Dialog.Add({ empty }), error: "" })
        : $.model,
    OpenedRename: ($, { id }) => {
      const row = listedRow($.model, id)
      return row && canOpen($.model)
        ? $.evolve({ dialog: Dialog.Rename({ row }), error: "" })
        : $.model
    },
    OpenedDelete: ($, { id }) => {
      const row = listedRow($.model, id)
      return row && canOpen($.model)
        ? $.evolve({ dialog: Dialog.Delete({ row }), error: "" })
        : $.model
    },
    WrappedTab: ($, { reverse }) => {
      const nameDialogOpen =
        Dialog.is("Add")($.model.dialog) || Dialog.is("Rename")($.model.dialog)
      if (nameDialogOpen && !reverse)
        return $.run(HtmlCommand.focus(nameRef, focused))
      const last = nameDialogOpen ? closeRef : confirmRef
      return $.run(HtmlCommand.focus(reverse ? last : cancelRef, focused))
    },
    FocusedControl: ($) => $.model,
    DismissedDialog: ($) => {
      if ($.model.pending) return $.model
      const { dialog } = $.model
      const trigger = Dialog.match(dialog, {
        Add: ({ empty }) => addRef(empty),
        Rename: ({ row }) => triggerRef(`rename:${row.id}`),
        Delete: ({ row }) => triggerRef(`delete:${row.id}`),
        Reauthenticate: () => addRef(false),
        Closed: () => addRef(false)
      })
      return $.evolve({ dialog: Dialog.Closed(), error: "" }).run(
        HtmlCommand.focus(trigger, focused)
      )
    },
    SubmittedName: ($, { name }) => {
      const { dialog, pending } = $.model
      if (pending) return $.model
      const trimmed = name.trim()
      switch (dialog._tag) {
        case "Add": {
          return $.evolve({ pending: true, error: "" }).run(
            manage(
              Operation.Add({
                name: trimmed,
                authenticatorAttachment: $.props.authenticatorAttachment
              })
            )
          )
        }
        case "Rename": {
          return trimmed
            ? $.evolve({ pending: true, error: "" }).run(
                manage(Operation.Rename({ id: dialog.row.id, name: trimmed }))
              )
            : $.evolve({ error: "Enter a name." })
        }
        case "Closed":
        case "Delete":
        case "Reauthenticate": {
          return $.model
        }
        default: {
          return $.model
        }
      }
    },
    ConfirmedDeletion: ($) => {
      const { dialog, pending } = $.model
      return dialog._tag === "Delete" && !pending
        ? $.evolve({ pending: true, error: "" }).run(
            manage(Operation.Delete({ id: dialog.row.id }))
          )
        : $.model
    },
    RequestedReauthentication: ($) =>
      $.model.dialog._tag === "Reauthenticate" && !$.model.pending
        ? $.evolve({ pending: true, error: "" }).run(
            manage(Operation.Reauthenticate())
          )
        : $.model,
    SettledOperation: ($, { result }) => {
      if (!$.model.pending) return $.model
      switch (result) {
        case "confirmed": {
          return $.evolve({
            dialog: Dialog.Closed(),
            list: List.Loading(),
            pending: false
          }).run(read)
        }
        case "stale": {
          return $.evolve({ dialog: Dialog.Reauthenticate(), pending: false })
        }
        case "signed-out": {
          return $.evolve({
            dialog: Dialog.Closed(),
            list: List.SignedOut(),
            pending: false
          })
        }
        case "failed": {
          return $.evolve({
            pending: false,
            error:
              commands.failureMessage ??
              "Could not complete the passkey action. Try again."
          })
        }
        default: {
          return $.model
        }
      }
    }
  })
  return Def.make({ init, update, view })
}

export const ConfiguredPasskeys = makePasskeys({
  list: ReadPasskeys,
  manage: ManagePasskey
})
