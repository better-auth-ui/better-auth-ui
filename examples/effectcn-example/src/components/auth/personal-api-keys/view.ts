import { apiKeysEmpty } from "../api-keys-empty"
import { Schema } from "effect"
import { Mount } from "effect/ui"
import { cn } from "#lib/cn"
import { buttonVariants } from "#ui/button"
import { card, cardContent } from "../../ui/card"
import { apiKeyPlugin, type PersonalApiKeyAdapter } from "./client"
import { type KeyRow, KeySort, personalApiKeyNameLimit } from "./contract"
import {
  makeCaptureIssuance,
  inputStyle as baseInputStyle
} from "./create-and-reveal"
import {
  Def,
  Message,
  type Model,
  Operation,
  PageRead,
  ready
} from "./definition"

const dateLabel = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  })

export function makePersonalKeyView(
  adapter?: PersonalApiKeyAdapter,
  externalPending = false
) {
  const labels =
    adapter?.options.localization ??
    (externalPending ? apiKeyPlugin().localization : undefined)
  const policy = adapter?.options.keyExpiration ?? {
    intervals: [30, 90],
    defaultInterval: 30,
    allowNever: true
  }
  const CaptureIssuance = makeCaptureIssuance(adapter)

  const isSort = Schema.is(KeySort)
  const inputStyle = `${baseInputStyle} h-8 rounded-lg py-1`
  const field = "grid gap-2 text-sm font-medium"
  const dialogStyle =
    "fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-xl bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/10 outline-none backdrop:bg-black/10 backdrop:backdrop-blur-xs"
  const paths = {
    key: "M2 21v-4l7-7a6 6 0 1 1 4 4l-2 2H8v3H5v2z M17 7h.01",
    edit: "m16 3 5 5-12 12-6 1 1-6z M14 5l5 5",
    close: "m6 6 12 12 M18 6 6 18",
    chevron: "m6 9 6 6 6-6"
  }
  const glyph = Def.fragment((h, name: keyof typeof paths, size?: string) =>
    h.svg
      .class(size ?? "size-4")
      .attrs({
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "2",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
        "aria-hidden": "true"
      })
      .children(h.path.attr("d", paths[name]))
  )
  const closeDialog = Def.fragment((h, disabled: boolean) =>
    h.button
      .attr("type", "button")
      .attr("aria-label", "Close")
      .disabled(disabled)
      .class(
        buttonVariants({
          variant: "ghost",
          size: "icon-sm",
          class: "absolute right-2 top-2"
        })
      )
      .on("click", Message.DismissedDialog())
      .children(glyph(h, "close"))
  )
  const dialogFooter =
    "-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end"
  const sortOptions: readonly (readonly [typeof KeySort.Type, string])[] = [
    ["createdAt:desc", labels?.newest ?? "Newest"],
    ["createdAt:asc", labels?.oldest ?? "Oldest"],
    ["name:asc", labels?.nameAscending ?? "Name (A–Z)"],
    ["name:desc", labels?.nameDescending ?? "Name (Z–A)"]
  ]

  const action = Def.fragment(
    (
      h,
      label: string,
      message: typeof Message.Type,
      disabled?: boolean,
      icon?: "edit" | "close",
      accessibleLabel?: string
    ) =>
      h.button
        .attr("type", "button")
        .attrs(accessibleLabel ? { "aria-label": accessibleLabel } : {})
        .disabled(disabled ?? false)
        .class(
          buttonVariants({
            variant: "outline",
            size: "sm",
            class: icon
              ? "gap-1 rounded-[min(var(--radius-md),12px)] text-[0.8rem] leading-[1.42857]"
              : "h-8 rounded-lg text-sm"
          }),
          "disabled:opacity-50"
        )
        .on("click", message)
        .children(icon && glyph(h, icon, "size-3.5"), label)
  )
  const errorMessage = Def.fragment(
    (h, error: string) =>
      error &&
      h.p
        .attr("role", "alert")
        .class("text-sm text-destructive")
        .children(error)
  )
  const submit = Def.fragment(
    (h, label: string, disabled: boolean, destructive = false) =>
      h.button
        .attr("type", "submit")
        .disabled(disabled)
        .class(
          buttonVariants({
            variant: destructive ? "destructive" : "default",
            class: destructive
              ? "h-8 rounded-lg bg-destructive/10 px-2.5 text-sm text-destructive hover:bg-destructive/20"
              : "h-8 rounded-lg px-2.5 text-sm"
          }),
          "disabled:opacity-50"
        )
        .children(label)
  )

  const configurations = adapter?.configurations ?? []
  const configurationField = Def.fragment((h, model: typeof Model.Type) => {
    if (!labels || configurations.length === 0) return undefined
    const disabled =
      PageRead.is("Loading")(model.read) ||
      PageRead.is("SignedOut")(model.read) ||
      !(
        Operation.is("Ready")(model.operation) ||
        Operation.is("Creating")(model.operation)
      )
    return h.div.class(field).children(
      h.label.attr("for", h.id("configuration")).children(labels.configuration),
      h.select
        .id(h.id("configuration"))
        .class(inputStyle)
        .attr("name", "configId")
        .disabled(disabled)
        .value(model.configId ?? "")
        .on("change", ({ value }) =>
          Message.ChangedConfiguration({ configId: value })
        )
        .children(
          ...configurations.map(({ id, label }) =>
            h.option.key(id).attr("value", id).children(label)
          )
        )
    )
  })
  const createDialog = Def.fragment((h, model: typeof Model.Type) => {
    const { operation, error } = model
    const pending = Operation.is("Issuing")(operation)
    return h.dialog
      .modal(Operation.is("Creating")(operation) || pending)
      .class(dialogStyle)
      .attr("aria-labelledby", h.id("create-title"))
      .attr("aria-describedby", h.id("create-description"))
      .on("cancel", Message.DismissedDialog())
      .children(
        h.form
          .attr("method", "dialog")
          .class("grid gap-6")
          .onMount(
            CaptureIssuance({ triggerId: h.id("create-trigger") }).pipe(
              Mount.map((status) => Message.ProgressedIssuance({ status }))
            )
          )
          .children(
            h.div.class("grid gap-2").children(
              h.h3
                .id(h.id("create-title"))
                .class(
                  "flex items-center gap-2 pr-7 text-base leading-none font-medium"
                )
                .children(
                  glyph(h, "key", "size-6"),
                  labels?.createApiKey ?? "Create API key"
                ),
              h.p
                .id(h.id("create-description"))
                .class("text-sm text-muted-foreground")
                .children(
                  labels?.apiKeysDescription ??
                    "Create a personal key for programmatic access."
                )
            ),
            h.label
              .class(field)
              .children(
                labels?.name ?? "Name",
                h.input
                  .class(inputStyle)
                  .attr("name", "name")
                  .attr("maxlength", String(personalApiKeyNameLimit))
                  .attr("placeholder", "Optional")
                  .attr("autocomplete", "off")
              ),
            (Operation.is("Creating")(operation) || pending) &&
              configurationField(h, model),
            policy &&
              h.div.class(field).children(
                h.label
                  .attr("for", h.id("expiration"))
                  .children(labels?.expiration ?? "Expiration"),
                h.select
                  .id(h.id("expiration"))
                  .class(inputStyle)
                  .attr("name", "expiration")
                  .value(String(policy.defaultInterval ?? "never"))
                  .children(
                    ...policy.intervals.map((days) =>
                      h.option
                        .key(String(days))
                        .attr("value", String(days))
                        .children(
                          `${days} ${days === 1 ? (labels?.day ?? "day") : (labels?.days ?? "days")}`
                        )
                    ),
                    policy.allowNever &&
                      h.option
                        .attr("value", "never")
                        .children(labels?.never ?? "Never")
                  )
              ),
            (pending || Operation.is("Creating")(operation)) &&
              errorMessage(h, error),
            h.div
              .class(dialogFooter)
              .children(
                action(h, "Cancel", Message.DismissedDialog(), pending),
                submit(
                  h,
                  pending
                    ? "Creating…"
                    : (labels?.createApiKey ?? "Create API key"),
                  pending || !PageRead.is("Loaded")(model.read)
                )
              ),
            closeDialog(h, pending)
          )
      )
  })

  const editDialog = Def.fragment(
    (h, { operation, error }: typeof Model.Type) => {
      if (
        !Operation.is("Editing")(operation) &&
        !Operation.is("Renaming")(operation)
      )
        return undefined
      const pending = Operation.is("Renaming")(operation)
      return h.dialog
        .modal(true)
        .class(dialogStyle)
        .attr("aria-labelledby", h.id("edit-title"))
        .on("cancel", Message.DismissedDialog())
        .children(
          h.form
            .class("grid gap-6")
            .on("submit", ({ entries }) => {
              const name = entries.find(([key]) => key === "name")?.[1] ?? ""
              return Message.SubmittedRename({ name })
            })
            .children(
              h.h3
                .id(h.id("edit-title"))
                .class("pr-7 text-base leading-none font-medium")
                .children(labels?.editApiKey ?? "Edit API key"),
              h.label.class(field).children(
                labels?.name ?? "Name",
                h.input
                  .class(inputStyle)
                  .attr("name", "name")
                  .attr("maxlength", String(personalApiKeyNameLimit))
                  .attr("required", "")
                  .attr("value", operation.row.name ?? "")
              ),
              errorMessage(h, error),
              h.div
                .class(dialogFooter)
                .children(
                  action(h, "Cancel", Message.DismissedDialog(), pending),
                  submit(h, "Save changes", pending)
                ),
              closeDialog(h, pending)
            )
        )
    }
  )

  const deleteDialog = Def.fragment(
    (h, { operation, error }: typeof Model.Type) => {
      if (
        !Operation.is("ConfirmingDeletion")(operation) &&
        !Operation.is("Deleting")(operation)
      )
        return undefined
      const pending = Operation.is("Deleting")(operation)
      return h.dialog
        .modal(true)
        .attr("role", "alertdialog")
        .attr("aria-labelledby", h.id("delete-title"))
        .attr("aria-describedby", h.id("delete-warning"))
        .class(dialogStyle)
        .on("cancel", Message.DismissedDialog())
        .children(
          h.form
            .class("grid gap-4")
            .on("submit", Message.ConfirmedDeletion())
            .children(
              h.div
                .class(
                  "grid justify-items-center gap-1.5 text-center sm:grid-cols-[auto_1fr] sm:justify-items-start sm:gap-x-4 sm:text-left"
                )
                .children(
                  h.span
                    .class(
                      "mb-2 inline-flex size-10 items-center justify-center rounded-md bg-muted sm:row-span-2"
                    )
                    .children(glyph(h, "key", "size-6")),
                  h.h3
                    .id(h.id("delete-title"))
                    .class("font-semibold")
                    .children(labels?.deleteApiKey ?? "Delete API key"),
                  h.p
                    .id(h.id("delete-warning"))
                    .class("text-sm text-muted-foreground")
                    .children(
                      labels?.deleteApiKeyWarning ??
                        "This action cannot be undone. Any app using this key will lose access."
                    )
                ),
              h.label
                .class(field)
                .children(
                  operation.row.name || (labels?.apiKey ?? "API key"),
                  h.input
                    .class(
                      `${inputStyle} font-mono text-xs disabled:opacity-50`
                    )
                    .attr("readonly", "")
                    .disabled(true)
                    .value(operation.row.mask)
                ),
              errorMessage(h, error),
              h.div
                .class(dialogFooter)
                .children(
                  action(h, "Cancel", Message.DismissedDialog(), pending).attr(
                    "autofocus",
                    ""
                  ),
                  submit(
                    h,
                    labels?.deleteApiKey ?? "Delete API key",
                    pending,
                    true
                  )
                )
            )
        )
    }
  )

  const keyRow = Def.fragment((h, row: typeof KeyRow.Type, enabled: boolean) =>
    h.li
      .key(`row-${row.id}`)
      .class(
        "flex w-full flex-wrap items-center gap-2.5 rounded-lg border border-transparent px-3 py-2.5"
      )
      .children(
        glyph(h, "key", "size-4 shrink-0 translate-y-0.5 self-start"),
        h.div
          .class(
            "flex min-w-0 flex-[1_1_12rem] flex-col gap-1 text-sm leading-[1.75] text-muted-foreground"
          )
          .children(
            h.p
              .class(
                "break-words text-sm leading-snug font-medium text-foreground"
              )
              .children(row.name || (labels?.apiKey ?? "API key")),
            h.code.class("break-all").children(row.mask),
            h.p.children(
              `${labels?.created ?? "Created"} ${dateLabel(row.createdAt)}`
            ),
            h.p.children(
              row.expiresAt
                ? `${labels?.expires ?? "Expires"} ${dateLabel(row.expiresAt)}`
                : (labels?.neverExpires ?? "Never expires")
            ),
            h.p.children(
              `${row.enabled ? (labels?.enabled ?? "Enabled") : (labels?.disabled ?? "Disabled")} · ${labels?.requests ?? "Requests"}: ${row.requestCount}`,
              row.remaining !== null &&
                ` · ${labels?.remaining ?? "Remaining"}: ${row.remaining}`
            ),
            h.p.children(
              `${labels?.lastRequest ?? "Last request"}: ${row.lastRequest ? dateLabel(row.lastRequest) : (labels?.neverRequested ?? "Never")}`
            )
          ),
        h.div
          .class("flex flex-wrap gap-2")
          .children(
            !h.props.hideUpdate &&
              action(
                h,
                labels?.editApiKey ?? "Edit API key",
                Message.OpenedEdit({ id: row.id }),
                !enabled,
                "edit"
              ),
            !h.props.hideDelete &&
              action(
                h,
                labels?.deleteApiKey === "Delete API key"
                  ? "Delete"
                  : (labels?.deleteApiKey ?? "Delete"),
                Message.OpenedDelete({ id: row.id }),
                !enabled,
                "close",
                labels?.deleteApiKey ?? "Delete API key"
              )
          )
      )
  )

  const createButton = Def.fragment((h, enabled: boolean, id: string) =>
    h.button
      .id(h.id(id))
      .attr("type", "button")
      .disabled(!enabled)
      .class(
        buttonVariants({
          size: "sm",
          class:
            "bg-clip-padding rounded-[min(var(--radius-md),12px)] text-[0.8rem] leading-[1.42857]"
        }),
        "disabled:opacity-50"
      )
      .on("click", Message.OpenedCreate())
      .children(labels?.createApiKey ?? "Create API key")
  )

  const listContent = Def.fragment((h, model: typeof Model.Type) =>
    PageRead.match(model.read, {
      Loading: () =>
        h.div
          .attr("role", "status")
          .attrs({ "aria-busy": "true", "aria-label": "Loading API keys…" })
          .class("flex items-center gap-3 px-3 py-2.5")
          .children(
            h.span.class("size-10 shrink-0 animate-pulse rounded-md bg-muted"),
            h.div
              .class("grid gap-2")
              .children(
                h.span.class("h-4 w-28 animate-pulse rounded-md bg-muted"),
                h.span.class("h-3 w-36 animate-pulse rounded-md bg-muted"),
                h.span.class("h-3 w-32 animate-pulse rounded-md bg-muted")
              )
          ),

      Failed: () =>
        h.div
          .class("grid justify-items-start gap-2 p-4")
          .children(
            errorMessage(h, "Could not load personal API keys."),
            action(h, "Try again", Message.RetriedRead())
          ),

      SignedOut: () =>
        h.p
          .class("p-4 text-sm")
          .children("Sign in again to manage your personal API keys."),

      Loaded: ({ page }) =>
        page.rows.length === 0
          ? apiKeysEmpty({
              title: labels?.noApiKeys ?? "No API keys yet",
              description:
                labels?.apiKeysDescription ??
                "Create a personal key for programmatic access.",
              action:
                !h.props.hideCreate &&
                createButton(h, ready(model), "empty-create").attr(
                  "aria-labelledby",
                  `${h.id("empty-create")} ${h.id("empty-title")}`
                )
            })(h)
          : h.ul
              .class("m-0 list-none p-0")
              .children(
                ...page.rows.flatMap((row, index) =>
                  index
                    ? [
                        h.li
                          .key(`separator-${row.id}`)
                          .attr("role", "presentation")
                          .class("my-2 border-t"),
                        keyRow(h, row, ready(model))
                      ]
                    : [keyRow(h, row, ready(model))]
                )
              )
    })
  )

  return Def.view((h, model) => {
    const { read, pageIndex, sort, feedback } = model
    const canAct = ready(model)
    const hasNext = PageRead.is("Loaded")(read) && read.page.hasNext
    return h.section
      .attr("aria-labelledby", h.id("title"))
      .class(cn("grid gap-3", h.props.className))
      .children(
        h.div.class("flex flex-wrap items-end justify-between gap-3").children(
          h.h2
            .id(h.id("title"))
            .class("text-sm font-semibold")
            .children(
              configurations.length === 1 &&
                h.span
                  .class("sr-only")
                  .children(`${configurations[0]?.label} `),
              labels?.apiKeys ?? "Personal API keys"
            ),
          !h.props.hideCreate && createButton(h, canAct, "create-trigger")
        ),
        configurations.length > 1 &&
          !Operation.is("Creating")(model.operation) &&
          !Operation.is("Issuing")(model.operation) &&
          configurationField(h, model),
        h.div.class("relative w-fit max-w-full").children(
          h.select
            .attr("aria-label", labels?.sortBy ?? "Sort by")
            .disabled(!canAct)
            .class(
              "h-8 w-fit max-w-full appearance-none rounded-lg border border-input bg-transparent pr-7.5 pl-2.5 text-sm dark:bg-input/30 [field-sizing:content]"
            )
            .value(sort)
            .on("change", ({ value }) =>
              isSort(value) ? Message.ChangedSort({ sort: value }) : undefined
            )
            .children(
              ...sortOptions.map(([value, label]) =>
                h.option.key(value).attr("value", value).children(label)
              )
            ),
          glyph(
            h,
            "chevron",
            "pointer-events-none absolute top-2 right-2 mr-px size-4 text-muted-foreground"
          )
        ),
        card(h)
          .class("gap-y-0 pt-0 pb-0")
          .children(
            cardContent(h).class("pr-0 pl-0").children(listContent(h, model))
          ),
        (pageIndex > 0 || hasNext) &&
          h.div
            .class("flex justify-end gap-2")
            .children(
              action(
                h,
                labels?.previousPage ?? "Previous page",
                Message.ChangedPage({ direction: "previous" }),
                !canAct || pageIndex === 0
              ),
              action(
                h,
                labels?.nextPage ?? "Next page",
                Message.ChangedPage({ direction: "next" }),
                !canAct || !hasNext
              )
            ),
        feedback &&
          h.p
            .attr("role", "status")
            .class("text-sm text-muted-foreground")
            .children(feedback),
        !externalPending && !h.props.hideCreate && createDialog(h, model),
        !h.props.hideUpdate && editDialog(h, model),
        !h.props.hideDelete && deleteDialog(h, model)
      )
  })
}
