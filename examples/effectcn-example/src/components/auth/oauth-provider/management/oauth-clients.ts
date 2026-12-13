import {
  oauthProviderLocalization,
  type ManagedOAuthClient
} from "@better-auth-ui/core/plugins/oauth-provider"
import { Array, Effect, Schema } from "effect"
import { Command, Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { card } from "../../../ui/card"
import { actionMount, confirmChange } from "./dialog"
import { editClient, reveal, type OAuthClientsHost } from "./client-dialogs"
import { emptyState, icon, muted, props } from "./presentation"

const Client = Schema.Struct({
  client_id: Schema.String,
  client_name: Schema.String,
  application_type: Schema.Literals(["native", "web"]),
  scope: Schema.String,
  client_uri: Schema.String,
  logo_uri: Schema.String,
  disabled: Schema.Boolean,
  redirect_uris: Schema.Array(Schema.String)
})
function publicFields(c: ManagedOAuthClient): typeof Client.Type {
  return {
    client_id: c.client_id,
    client_name: c.client_name ?? "",
    application_type: c.application_type ?? "web",
    scope: c.scope ?? "",
    client_uri: c.client_uri ?? "",
    logo_uri: c.logo_uri ?? "",
    disabled: c.disabled ?? false,
    redirect_uris: c.redirect_uris
  }
}
const Phase = UiSchema.TaggedEnum({
  Loading: {},
  Ready: {
    clients: Schema.Array(Client),
    pending: Schema.Boolean,
    failed: Schema.Boolean
  },
  Failed: {}
})
const Message = UiSchema.TaggedEnum({
  LoadedClients: { clients: Schema.Array(Client) },
  RequestedRefresh: {},
  FailedList: {},
  ToggledClient: { id: Schema.String },
  FailedMutation: {}
})
const Def = Html.component({
  name: "OAuthClients",
  props,
  model: Phase,
  message: Message,
  restore: false
})

export function makeOAuthClients(host: OAuthClientsHost) {
  const l = { ...oauthProviderLocalization, ...host.localization }
  const { manager, owner } = host
  const list = Command.make("ListManagedOAuthClients", { args: {} }, () =>
    Effect.tryPromise(async (signal) =>
      Message.LoadedClients({
        clients: Array.map(await manager.list(owner, signal), publicFields)
      })
    ).pipe(Effect.orElseSucceed(() => Message.FailedList()))
  )
  const setDisabled = Command.make(
    "SetOAuthClientDisabled",
    { args: { id: Schema.String, disabled: Schema.Boolean } },
    ({ id, disabled }) =>
      Effect.tryPromise(async () => {
        await manager.setDisabled?.(owner, id, disabled)
        return Message.RequestedRefresh()
      }).pipe(Effect.orElseSucceed(() => Message.FailedMutation()))
  )
  const create = actionMount(
    "CreateOAuthClientEditor",
    {},
    (trigger, _args, signal, changed) => {
      editClient({ host, l, trigger, signal, changed })
    }
  )
  const action = actionMount(
    "ManageOAuthClient",
    { client: Client, kind: Schema.Literals(["edit", "delete", "rotate"]) },
    (trigger, { client, kind }, signal, changed) => {
      const ctx = { host, l, trigger, signal, changed }
      if (kind === "edit") {
        editClient(ctx, client)
        return
      }
      const deleting = kind === "delete"
      let rotated: ManagedOAuthClient | undefined
      confirmChange(trigger, {
        signal,
        l,
        title: deleting ? l.deleteClientTitle : l.rotateSecretTitle,
        description: deleting
          ? l.deleteClientDescription
          : l.rotateSecretDescription,
        label: deleting ? l.deleteClient : l.rotateSecret,
        destructive: deleting,
        submit: async () => {
          if (deleting) await manager.delete(owner, client.client_id)
          else rotated = await manager.rotateSecret(owner, client.client_id)
        },
        success: () => {
          if (rotated) reveal(ctx, rotated)
          else changed()
        }
      })
    }
  )
  const createButton = Def.fragment((h, disabled: boolean, outline: boolean) =>
    h.button
      .attr("type", "button")
      .disabled(disabled)
      .class(
        buttonVariants({
          size: "sm",
          variant: outline ? "outline" : "default",
          class:
            "gap-1 rounded-[min(var(--radius-md),12px)] text-[0.8rem] [&_svg]:size-3.5"
        })
      )
      .onMount(create({}).pipe(Mount.map(() => Message.RequestedRefresh())))
      .children(!outline && icon(h, "plus"), l.createClient)
  )
  const row = Def.fragment((h, c: typeof Client.Type, pending: boolean) =>
    h.div
      .key(c.client_id)
      .class(
        "flex flex-col gap-3 border-b border-dashed p-4 last:border-0 sm:flex-row sm:items-start sm:justify-between"
      )
      .children(
        h.div
          .class("flex min-w-0 gap-3")
          .children(
            h.div
              .class(
                "mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg bg-muted"
              )
              .children(icon(h, "code")),
            h.div
              .class("min-w-0")
              .children(
                h.div
                  .class("flex flex-wrap items-center gap-2")
                  .children(
                    h.p
                      .class("truncate text-sm font-medium")
                      .children(c.client_name || l.application),
                    h.span
                      .class(
                        "rounded-full px-2 py-0.5 text-xs font-medium",
                        c.disabled
                          ? "bg-destructive/10 text-destructive"
                          : "bg-secondary text-secondary-foreground"
                      )
                      .children(c.disabled ? l.disabled : l.enabled)
                  ),
                h.p
                  .class(
                    "mt-1 truncate font-mono text-xs text-muted-foreground"
                  )
                  .children(c.client_id),
                h.p
                  .class("mt-1 text-xs text-muted-foreground")
                  .children(
                    `${c.redirect_uris.length} ${l.redirectUrls.toLowerCase()}`
                  )
              )
          ),
        h.div.class("flex shrink-0 flex-wrap items-center gap-1").children(
          !!manager.setDisabled &&
            h.button
              .attrs({
                type: "button",
                role: "switch",
                "aria-label": c.disabled ? l.disabled : l.enabled,
                "aria-checked": c.disabled ? "false" : "true"
              })
              .disabled(pending)
              .class(
                "inline-flex h-4 w-7 items-center rounded-full",
                c.disabled ? "bg-input" : "bg-primary"
              )
              .on("click", Message.ToggledClient({ id: c.client_id }))
              .children(
                h.span.class(
                  "size-3.5 rounded-full bg-background",
                  !c.disabled && "translate-x-3"
                )
              ),
          ...Array.map(
            [
              ["edit", l.editClient, "edit"],
              ["rotate", l.rotateSecret, "rotate"],
              ["delete", l.deleteClient, "trash"]
            ] as const,
            ([kind, label, glyph]) =>
              h.button
                .attrs({ type: "button", "aria-label": label })
                .class(buttonVariants({ variant: "ghost", size: "icon-sm" }))
                .onMount(
                  action({ client: c, kind }).pipe(
                    Mount.map(() => Message.RequestedRefresh())
                  )
                )
                .children(icon(h, glyph))
          )
        )
      )
  )
  return Def.make({
    init: ($) => $.set(Phase.Loading()).run(list.make({})),
    update: {
      LoadedClients: ($, { clients }) =>
        $.set(Phase.Ready({ clients, pending: false, failed: false })),
      FailedList: ($) => $.set(Phase.Failed()),
      RequestedRefresh: ($) => $.run(list.make({})),
      ToggledClient: ($, { id }) => {
        if (
          !Phase.is("Ready")($.model) ||
          $.model.pending ||
          !manager.setDisabled
        )
          return $
        const c = $.model.clients.find((client) => client.client_id === id)
        return c
          ? $.set(
              Phase.Ready({
                clients: $.model.clients,
                pending: true,
                failed: false
              })
            ).run(setDisabled.make({ id, disabled: !c.disabled }))
          : $
      },
      FailedMutation: ($) =>
        Phase.is("Ready")($.model)
          ? $.set(
              Phase.Ready({
                clients: $.model.clients,
                pending: false,
                failed: true
              })
            )
          : $
    },
    view: (h, phase) =>
      h.section.class("flex flex-col gap-3", h.props.className).children(
        h.div
          .class("flex items-end justify-between gap-3")
          .children(
            h.div
              .class("flex min-w-0 flex-col gap-1")
              .children(
                h.h2
                  .class("truncate text-sm font-semibold")
                  .children(l.oauthClients),
                h.p.class(muted).children(l.oauthClientsDescription)
              ),
            createButton(h, Phase.is("Loading")(phase), false)
          ),
        card(h, { className: "gap-0 py-0!" }).children(
          Phase.match(phase, {
            Loading: () =>
              h.div
                .class("grid min-h-28 place-items-center")
                .attr("aria-busy", "true")
                .children(
                  h.span.class(
                    "size-4 animate-spin rounded-full border-2 border-current border-r-transparent"
                  ),
                  h.span.class("sr-only").children(l.oauthClients)
                ),
            Failed: () =>
              h.button
                .on("click", Message.RequestedRefresh())
                .children(l.tryAgain),
            Ready: ({ clients, pending, failed }) =>
              h.div.children(
                failed && h.p.attr("role", "alert").children(l.tryAgain),
                Array.isReadonlyArrayEmpty(clients)
                  ? h.div
                      .class(
                        "flex min-h-40 flex-col items-center justify-center gap-3 p-6 text-center"
                      )
                      .children(
                        emptyState(
                          h,
                          "code",
                          l.noOAuthClients,
                          l.noOAuthClientsDescription
                        ),
                        createButton(h, false, true)
                      )
                  : Array.map(clients, (c) => row(h, c, pending))
              )
          })
        )
      )
  })
}
