import {
  groupOAuthConsents,
  oauthProviderLocalization,
  resolveOAuthScopeMetadata,
  sanitizeOAuthClientUrl,
  type OAuthConsentRecord,
  type OAuthScopeMetadataSource,
  type OAuthProviderLocalization
} from "@better-auth-ui/core/plugins/oauth-provider"
import { Array, Effect, Schema } from "effect"
import { Command, Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { card } from "../../../ui/card"
import { actionMount, confirmChange } from "./dialog"
import { props, emptyState, skeleton, icon, muted } from "./presentation"

export type AuthorizedApplicationsHost = {
  listConsents: (signal: AbortSignal) => Promise<readonly OAuthConsentRecord[]>
  publicClient: (
    id: string,
    signal: AbortSignal
  ) => Promise<{
    client_name?: string | null
    logo_uri?: string | null
    client_uri?: string | null
  } | null>
  deleteConsent: (id: string) => Promise<void>
  scopeMetadata?: OAuthScopeMetadataSource | undefined
  localization?: Partial<OAuthProviderLocalization>
}
const Row = Schema.Struct({
  id: Schema.String,
  ids: Schema.Array(Schema.String),
  scopes: Schema.Array(Schema.String),
  date: Schema.String
})
const Meta = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  logo: Schema.String,
  website: Schema.String
})
const Phase = UiSchema.TaggedEnum({
  Loading: {},
  Failed: {},
  Ready: { rows: Schema.Array(Row), meta: Schema.Array(Meta) }
})
const Message = UiSchema.TaggedEnum({
  LoadedApplications: { rows: Schema.Array(Row) },
  LoadedMetadata: { meta: Meta },
  FailedList: {},
  RequestedRefresh: {}
})
const Def = Html.component({
  name: "AuthorizedApplications",
  props,
  model: Phase,
  message: Message,
  restore: false
})
const loading = Def.fragment((h) =>
  h.div
    .attr("aria-busy", "true")
    .class("flex items-center gap-3 p-4")
    .children(
      h.div.class(skeleton, "size-10"),
      h.div
        .class("grid gap-1.5")
        .children(
          h.div.class(skeleton, "h-4 w-32"),
          h.div.class(skeleton, "h-3 w-40"),
          h.div
            .class("flex gap-1.5")
            .children(
              h.div.class(skeleton, "h-5 w-20 rounded-full"),
              h.div.class(skeleton, "h-5 w-24 rounded-full")
            )
        )
    )
)

export function makeAuthorizedApplications(host: AuthorizedApplicationsHost) {
  const l = { ...oauthProviderLocalization, ...host.localization }
  const list = Command.make("ListAuthorizedApplications", { args: {} }, () =>
    Effect.tryPromise(async (signal) =>
      Message.LoadedApplications({
        rows: Array.map(
          groupOAuthConsents(await host.listConsents(signal)),
          (app) => ({
            id: app.clientId,
            ids: app.consentIds,
            scopes: app.scopes,
            date:
              app.updatedAt?.toLocaleDateString(undefined, {
                dateStyle: "medium"
              }) ?? ""
          })
        )
      })
    ).pipe(Effect.orElseSucceed(() => Message.FailedList()))
  )
  const read = Command.make(
    "ReadPublicOAuthMetadata",
    { args: { id: Schema.String } },
    ({ id }) =>
      Effect.tryPromise(async (signal) => {
        const client = await host.publicClient(id, signal)
        return Message.LoadedMetadata({
          meta: {
            id,
            name: client?.client_name || id,
            logo: sanitizeOAuthClientUrl(client?.logo_uri) ?? "",
            website: sanitizeOAuthClientUrl(client?.client_uri) ?? ""
          }
        })
      }).pipe(
        Effect.orElseSucceed(() =>
          Message.LoadedMetadata({
            meta: { id, name: id, logo: "", website: "" }
          })
        )
      )
  )
  const remove = actionMount(
    "ConfirmOAuthConsentRemoval",
    { ids: Schema.Array(Schema.String), name: Schema.String },
    (button, { ids, name }, signal, changed) => {
      let next = 0
      confirmChange(button, {
        signal,
        title: l.removeAuthorizationTitle,
        description: l.removeAuthorizationDescription,
        label: l.remove,
        clientName: name,
        destructive: true,
        l,
        submit: async () => {
          for (; next < ids.length && !signal.aborted; next++) {
            const id = ids[next]
            if (id !== undefined) await host.deleteConsent(id)
          }
        },
        dismissed: () => {
          if (next > 0) changed()
        },
        success: changed
      })
    }
  )
  const row = Def.fragment(
    (h, app: typeof Row.Type, meta: typeof Meta.Type | undefined) =>
      h.div
        .key(app.id)
        .class(
          "grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-4 border-b p-4 last:border-0 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
        )
        .children(
          h.div
            .class(
              "relative grid size-10 place-items-center overflow-hidden rounded-md bg-muted",
              !meta && skeleton
            )
            .children(
              meta && icon(h, "shield"),
              meta?.logo &&
                h.img
                  .attrs({
                    src: meta.logo,
                    alt: meta.name,
                    referrerpolicy: "no-referrer"
                  })
                  .class("absolute inset-0 size-full object-cover")
            ),
          h.div.class("grid min-w-0 gap-1").children(
            meta
              ? h.p.class("text-sm font-medium").children(meta.name)
              : h.div.class(skeleton, "h-4 w-32"),
            meta?.website &&
              h.a
                .attrs({
                  href: meta.website,
                  rel: "noreferrer",
                  target: "_blank"
                })
                .class(
                  "truncate text-xs text-muted-foreground underline-offset-4 hover:underline"
                )
                .children(meta.website),
            app.date &&
              h.p.class(muted).children(`${l.lastAuthorized} ${app.date}`)
          ),
          h.button
            .attr("type", "button")
            .class(
              buttonVariants({ size: "sm", variant: "outline" }),
              "col-start-2 justify-self-start sm:col-start-3 sm:row-start-1"
            )
            .onMount(
              remove({ ids: app.ids, name: meta?.name ?? app.id }).pipe(
                Mount.map(() => Message.RequestedRefresh())
              )
            )
            .children(l.removeAuthorization),
          Array.isReadonlyArrayNonEmpty(app.scopes) &&
            h.details
              .class("group col-span-full sm:col-span-2 sm:col-start-2")
              .children(
                h.summary
                  .class(
                    "flex w-fit cursor-pointer list-none items-center gap-2 rounded-sm text-sm text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
                  )
                  .children(
                    icon(h, "chevron", "size-4 group-open:rotate-90"),
                    `${l.permissions} (${app.scopes.length})`
                  ),
                h.ul
                  .class("mt-3 grid gap-3 rounded-lg bg-muted/50 p-4")
                  .children(
                    ...Array.map(app.scopes, (scope) => {
                      const s = resolveOAuthScopeMetadata(
                        host.scopeMetadata,
                        scope,
                        { clientId: app.id, requestedScopes: app.scopes }
                      )
                      return h.li
                        .key(scope)
                        .class("flex gap-3")
                        .children(
                          icon(h, "check"),
                          h.div
                            .class("grid min-w-0 gap-1")
                            .children(
                              h.p
                                .class("text-sm font-medium wrap-break-word")
                                .children(s.label),
                              s.description &&
                                h.p
                                  .class("text-sm/5 text-muted-foreground")
                                  .children(s.description)
                            )
                        )
                    })
                  )
              )
        )
  )
  return Def.make({
    init: ($) => $.set(Phase.Loading()).run(list.make({})),
    update: {
      LoadedApplications: ($, { rows }) => {
        let next = $.set(Phase.Ready({ rows, meta: [] }))
        for (const app of rows) next = next.run(read.make({ id: app.id }))
        return next
      },
      LoadedMetadata: ($, { meta }) =>
        Phase.is("Ready")($.model)
          ? $.set(
              Phase.Ready({ rows: $.model.rows, meta: [...$.model.meta, meta] })
            )
          : $,
      FailedList: ($) => $.set(Phase.Failed()),
      RequestedRefresh: ($) => $.set(Phase.Loading()).run(list.make({}))
    },
    view: (h, phase) =>
      h.section.class("flex flex-col gap-3", h.props.className).children(
        h.h2
          .class("truncate text-sm font-semibold")
          .children(l.connectedApplications),
        card(h, { className: "gap-0 py-0" }).children(
          Phase.match(phase, {
            Loading: () => loading(h),
            Failed: () =>
              h.button
                .on("click", Message.RequestedRefresh())
                .children(l.tryAgain),
            Ready: ({ rows, meta }) =>
              Array.isReadonlyArrayEmpty(rows)
                ? h.div
                    .class("p-6")
                    .children(
                      emptyState(
                        h,
                        "shield",
                        l.noConnectedApplications,
                        l.connectedApplicationsDescription
                      )
                    )
                : h.div.children(
                    ...Array.map(rows, (app) =>
                      row(
                        h,
                        app,
                        meta.find((item) => item.id === app.id)
                      )
                    )
                  )
          })
        )
      )
  })
}
