import { Array, Schema } from "effect"
import { Mount } from "effect/ui"
import { Html } from "effect/ui/html"
import { apiKeysEmpty } from "../api-keys-empty"
import { buttonVariants } from "#ui/button"
import { KeySort, personalApiKeyNameLimit } from "../personal-api-keys/contract"
import {
  makeCaptureIssuance,
  dialogStyle,
  inputStyle
} from "../personal-api-keys/create-and-reveal"
import {
  Message,
  Model,
  Operation,
  PageRead,
  ready
} from "../personal-api-keys/definition"
import { makePersonalApiKeys } from "../personal-api-keys/personal-api-keys"
import {
  makeOrganizationKeyScope,
  type OrganizationKeySettings
} from "./client"

const Def = Html.component({
  name: "OrganizationApiKeys",
  props: Schema.Struct({
    className: Schema.optionalKey(Schema.String),
    organizationSlug: Schema.optionalKey(Schema.String)
  }),
  model: Model,
  message: Message,
  restore: false
})
const action = Def.fragment(
  (h, label: string, message: typeof Message.Type, disabled?: boolean) =>
    h.button
      .attr("type", "button")
      .class(buttonVariants({ variant: "outline", size: "sm" }))
      .disabled(disabled ?? false)
      .on("click", message)
      .children(label)
)
const isSort = Schema.is(KeySort)

/** Construct a fresh instance per organization, configuration and access revision. */
export function makeOrganizationApiKeys(settings: OrganizationKeySettings) {
  const adapter = makeOrganizationKeyScope(settings)
  if (!adapter?.permissions()) return null
  return makeScopedCard(adapter)
}

function makeScopedCard(
  adapter: NonNullable<ReturnType<typeof makeOrganizationKeyScope>>
) {
  const shared = makePersonalApiKeys(adapter)
  const capture = makeCaptureIssuance(adapter)
  const { localization: l, keyExpiration: policy } = adapter.options
  const init = Def.init(($) => {
    const next = shared.init({})
    return $.set(next.model).run(...next.commands)
  })
  const update = Def.update(($, msg) => {
    const access = adapter.permissions()
    if (!access)
      return $.evolve({
        read: PageRead.SignedOut(),
        operation: Operation.Ready(),
        feedback: "",
        error: ""
      })
    if (
      (Message.is("OpenedCreate")(msg) && !access.create) ||
      ((Message.is("OpenedEdit")(msg) || Message.is("SubmittedRename")(msg)) &&
        !access.update) ||
      ((Message.is("OpenedDelete")(msg) ||
        Message.is("ConfirmedDeletion")(msg)) &&
        !access.delete)
    )
      return $.model
    const next = shared.update($.model, msg, {})
    return $.set(next.model).run(...next.commands)
  })
  const createDialog = Def.fragment((h, model: typeof Model.Type) => {
    const busy = Operation.is("Issuing")(model.operation)
    return h.dialog
      .modal(Operation.is("Creating")(model.operation) || busy)
      .class(dialogStyle)
      .attr("aria-label", l.createApiKey)
      .on("cancel", Message.DismissedDialog())
      .children(
        h.form
          .class("grid gap-3")
          .onMount(
            capture({ triggerId: h.id("create") }).pipe(
              Mount.map((status) => Message.ProgressedIssuance({ status }))
            )
          )
          .children(
            h.h3.children(l.createApiKey),
            h.label.children(
              l.name,
              h.input
                .class(inputStyle)
                .attr("name", "name")
                .attr("maxlength", String(personalApiKeyNameLimit))
            ),
            policy &&
              h.div.class("grid gap-2").children(
                h.label.attr("for", h.id("expiration")).children(l.expiration),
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
                        .children(`${days} ${days === 1 ? l.day : l.days}`)
                    ),
                    policy.allowNever &&
                      h.option.attr("value", "never").children(l.never)
                  )
              ),
            model.error && h.p.attr("role", "alert").children(model.error),
            action(h, "Cancel", Message.DismissedDialog(), busy),
            h.button
              .attr("type", "submit")
              .disabled(busy)
              .children(l.createApiKey)
          )
      )
  })
  const mutationDialog = Def.fragment((h, model: typeof Model.Type) => {
    const op = model.operation
    if (!("row" in op)) return undefined
    const edit = Operation.is("Editing")(op) || Operation.is("Renaming")(op)
    const access = adapter.permissions()
    if (!(edit ? access?.update : access?.delete)) return undefined
    const busy = Operation.is("Renaming")(op) || Operation.is("Deleting")(op)
    const title = edit ? l.editApiKey : l.deleteApiKey
    return h.dialog
      .modal(true)
      .class(dialogStyle)
      .attr("aria-label", title)
      .on("cancel", Message.DismissedDialog())
      .children(
        h.form
          .class("grid gap-3")
          .on("submit", ({ entries }) =>
            edit
              ? Message.SubmittedRename({
                  name: entries.find(([key]) => key === "name")?.[1] ?? ""
                })
              : Message.ConfirmedDeletion()
          )
          .children(
            h.h3.children(title),
            edit
              ? h.label.children(
                  l.name,
                  h.input
                    .class(inputStyle)
                    .attr("name", "name")
                    .attr("required", "")
                    .attr("value", op.row.name ?? "")
                )
              : h.p.children(
                  l.deleteApiKeyWarning,
                  " ",
                  op.row.name ?? op.row.mask
                ),
            model.error && h.p.attr("role", "alert").children(model.error),
            action(h, "Cancel", Message.DismissedDialog(), busy),
            h.button.attr("type", "submit").disabled(busy).children(title)
          )
      )
  })
  const view = Def.view((h, model) => {
    const access = adapter.permissions()
    if (!access || PageRead.is("SignedOut")(model.read)) return h.div
    const enabled = ready(model)
    const labels = [
      ["createdAt:desc", l.newest],
      ["createdAt:asc", l.oldest],
      ["name:asc", l.nameAscending],
      ["name:desc", l.nameDescending]
    ] as const
    return h.section
      .class("grid gap-3", h.props.className)
      .attrs(
        h.props.organizationSlug === undefined
          ? {}
          : { "data-organization-slug": h.props.organizationSlug }
      )
      .attr("aria-label", l.apiKeys)
      .children(
        h.h2.children(l.apiKeys),
        access.create &&
          h.button
            .id(h.id("create"))
            .attr("type", "button")
            .disabled(!enabled)
            .class(buttonVariants({ size: "sm" }))
            .on("click", Message.OpenedCreate())
            .children(l.createApiKey),
        h.select
          .attr("aria-label", l.sortBy)
          .disabled(!enabled)
          .value(model.sort)
          .on("change", ({ value }) =>
            isSort(value) ? Message.ChangedSort({ sort: value }) : undefined
          )
          .children(
            ...labels.map(([value, label]) =>
              h.option.key(value).attr("value", value).children(label)
            )
          ),
        PageRead.match(model.read, {
          Loading: () =>
            h.p.attr("aria-busy", "true").children("Loading API keys…"),
          SignedOut: () => h.div,
          Failed: () =>
            action(
              h,
              "Could not load API keys. Try again",
              Message.RetriedRead()
            ),
          Loaded: ({ page }) =>
            h.div.class("grid gap-2").children(
              Array.isReadonlyArrayEmpty(page.rows) &&
                apiKeysEmpty({
                  title: l.noApiKeys,
                  description: l.apiKeysDescription,
                  ...(access.create && {
                    action: action(
                      h,
                      l.createApiKey,
                      Message.OpenedCreate(),
                      !enabled
                    )
                  })
                })(h),
              h.ul.children(
                ...page.rows.map((row) =>
                  h.li
                    .key(row.id)
                    .class("flex flex-wrap items-center gap-2")
                    .children(
                      h.span.children(row.name || l.apiKey),
                      h.code.children(row.mask),
                      h.span.children(
                        `${l.created}: ${new Date(row.createdAt).toLocaleDateString()}`
                      ),
                      h.span.children(
                        row.expiresAt
                          ? `${l.expires}: ${new Date(row.expiresAt).toLocaleDateString()}`
                          : l.neverExpires
                      ),
                      h.span.children(row.enabled ? l.enabled : l.disabled),
                      h.span.children(`${l.requests}: ${row.requestCount}`),
                      row.remaining !== null &&
                        h.span.children(`${l.remaining}: ${row.remaining}`),
                      h.span.children(
                        `${l.lastRequest}: ${row.lastRequest ? new Date(row.lastRequest).toLocaleString() : l.neverRequested}`
                      ),
                      access.update &&
                        action(
                          h,
                          l.editApiKey,
                          Message.OpenedEdit({ id: row.id }),
                          !enabled
                        ),
                      access.delete &&
                        action(
                          h,
                          l.deleteApiKey,
                          Message.OpenedDelete({ id: row.id }),
                          !enabled
                        )
                    )
                )
              ),
              model.pageIndex > 0 &&
                action(
                  h,
                  l.previousPage,
                  Message.ChangedPage({ direction: "previous" }),
                  !enabled
                ),
              page.hasNext &&
                action(
                  h,
                  l.nextPage,
                  Message.ChangedPage({ direction: "next" }),
                  !enabled
                )
            )
        }),
        model.feedback && h.p.attr("role", "status").children(model.feedback),
        access.create && createDialog(h, model),
        mutationDialog(h, model)
      )
  })
  return Def.make({ init, update, view })
}

const publicProps = Schema.Struct({
  className: Schema.optionalKey(Schema.String),
  organizationId: Schema.String,
  organizationSlug: Schema.String
})
export type OrganizationApiKeysProps = typeof publicProps.Type

const PublicDef = Html.component({
  name: "ConfiguredOrganizationApiKeys",
  props: publicProps,
  model: Schema.Null,
  message: Schema.Never,
  restore: false
})

/** Bind one authoritative tenant/configuration per host access revision. */
export function configureOrganizationApiKeys(
  settings?: OrganizationKeySettings
) {
  const boundId = settings?.organizationId
  const adapter = settings && makeOrganizationKeyScope(settings)
  const Card = adapter && makeScopedCard(adapter)
  const OrganizationApiKeys = PublicDef.make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      if (!Card || h.props.organizationId !== boundId) return h.div
      const state = adapter.accessState()
      if (state === "pending") {
        return h.section
          .class("grid gap-3", h.props.className)
          .attr("role", "status")
          .attr("aria-busy", "true")
          .attr("aria-label", adapter.options.localization.apiKeys)
          .children(
            h.div
              .class("animate-pulse rounded-md bg-muted h-20")
              .attr("aria-hidden", "true")
          )
      }
      if (!state) return h.div
      return Card(h, { key: boundId, props: h.props })
    }
  })
  return { OrganizationApiKeys }
}

export const { OrganizationApiKeys } = configureOrganizationApiKeys()
