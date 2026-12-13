import { AuthSettings } from "@better-auth-ui/effect-ui"
import { Array, Effect, Option, Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Button } from "#ui/button"
import { card, cardHeader, cardTitle, cardContent } from "../../ui/card"
import { readSsoOptions } from "../sso-plugin"
import {
  AccessDenied,
  manageSso,
  type ManagementClient,
  type ManagementOptions,
  ProviderAction,
  ProviderRow
} from "./providers"

const Phase = UiSchema.TaggedEnum({
  Pending: {},
  Failed: { denied: Schema.Boolean },
  Ready: {
    rows: Schema.Array(ProviderRow),
    notice: Schema.Option(Schema.String)
  }
})
const Message = UiSchema.TaggedEnum({
  RequestedAction: { action: ProviderAction },
  SettledAction: { phase: Phase }
})
const Def = Html.component({
  name: "OrganizationSsoProviders",
  model: Phase,
  message: Message,
  props: Schema.Struct({}),
  restore: false
})

const requested = (action: typeof ProviderAction.Type) =>
  Message.RequestedAction({ action })

export function organizationSsoFromSettings(
  client: ManagementClient,
  options: ManagementOptions
) {
  return Effect.gen(function* () {
    const maybeOptions = readSsoOptions(yield* AuthSettings)
    if (Option.isNone(maybeOptions) || !maybeOptions.value.organization)
      return Option.none()
    const copy = maybeOptions.value.localization
    const operation = Command.make(
      "ManageSsoProviders",
      { args: { action: ProviderAction } },
      ({ action }) =>
        Effect.tryPromise({
          try: (signal) => manageSso(client, { ...options, signal, action }),
          catch: (error) => error instanceof AccessDenied
        }).pipe(
          Effect.match({
            onSuccess: (rows) =>
              Phase.Ready({
                rows,
                notice: ProviderAction.match(action, {
                  List: () => Option.none<string>(),
                  Register: () => Option.some(copy.providerCreated),
                  Update: () => Option.some(copy.providerUpdated),
                  Delete: () => Option.some(copy.providerDeleted),
                  Request: () => Option.some(copy.domainVerificationRequested),
                  Verify: () => Option.some(copy.domainVerified)
                })
              }),
            onFailure: (denied) => Phase.Failed({ denied })
          })
        )
    )
    const run = (action: typeof ProviderAction.Type) =>
      operation
        .make({ action })
        .pipe(Command.map((phase) => Message.SettledAction({ phase })))
    const field = Def.fragment(
      (
        h,
        {
          label,
          name,
          type = "text",
          value
        }: {
          readonly label: string
          readonly name: string
          readonly type?: string
          readonly value?: string
        }
      ) =>
        h.label.class("grid gap-2 text-sm font-medium").children(
          label,
          h.input
            .attrs({
              name,
              type,
              value,
              required: "",
              autocomplete: type === "password" ? "new-password" : "off"
            })
            .class("h-10 rounded-md border px-3")
        )
    )
    const register = Def.fragment((h) =>
      h.details.children(
        h.summary
          .class("cursor-pointer font-medium")
          .children(copy.addProvider, " · ", copy.oidc),
        h.form
          .attrs({ method: "post" })
          .class("mt-4 grid gap-3")
          .on(
            "submit",
            ({ fields }) =>
              requested(
                ProviderAction.Register({
                  providerId: fields["providerId"]?.trim() ?? "",
                  domain: fields["domain"]?.trim() ?? "",
                  issuer: fields["issuer"]?.trim() ?? "",
                  clientId: fields["clientId"]?.trim() ?? "",
                  clientSecret: Redacted.make(fields["clientSecret"] ?? "")
                })
              ),
            { preventDefault: "always" }
          )
          .children(
            field(h, { name: "providerId", label: copy.providerId }),
            field(h, { name: "domain", label: copy.domain }),
            field(h, { name: "issuer", label: copy.issuer, type: "url" }),
            field(h, { name: "clientId", label: copy.clientId }),
            field(h, {
              name: "clientSecret",
              label: copy.clientSecret,
              type: "password"
            }),
            Button(h, { props: { type: "submit" } }).children(copy.saveProvider)
          )
      )
    )
    const row = Def.fragment(
      (h, { providerId, domain, verified }: typeof ProviderRow.Type) =>
        h.section
          .key(providerId)
          .class("grid gap-3 border-t pt-4")
          .children(
            h.h3.class("font-medium").children(providerId),
            h.form
              .attr("method", "post")
              .class("grid gap-3")
              .on(
                "submit",
                ({ fields }) =>
                  requested(
                    ProviderAction.Update({
                      providerId,
                      domain: fields["domain"]?.trim() ?? ""
                    })
                  ),
                { preventDefault: "always" }
              )
              .children(
                field(h, { label: copy.domain, name: "domain", value: domain }),
                Button(h, {
                  props: { type: "submit" },
                  variant: "secondary"
                }).children(copy.saveProvider)
              ),
            verified
              ? h.p.children(copy.domainVerified)
              : h.div.class("grid gap-2").children(
                  h.p
                    .class("text-sm text-muted-foreground")
                    .children(copy.domainVerificationDescription),
                  Button(h, {
                    variant: "secondary",
                    onPress: requested(ProviderAction.Request({ providerId }))
                  }).children(copy.requestNewToken),
                  Button(h, {
                    onPress: requested(ProviderAction.Verify({ providerId }))
                  }).children(copy.verifyDomain)
                ),
            h.details.children(
              h.summary
                .class("cursor-pointer text-destructive")
                .children(copy.deleteProvider),
              h.p
                .class("my-2 text-sm")
                .children(copy.deleteProviderDescription),
              Button(h, {
                variant: "destructive",
                onPress: requested(ProviderAction.Delete({ providerId }))
              }).children(copy.deleteProvider)
            )
          )
    )
    const OrganizationSsoProviders = Def.make({
      init: ($) => $.set(Phase.Pending()).run(run(ProviderAction.List())),
      update: {
        RequestedAction: ($, { action }) =>
          Phase.is("Pending")($.model)
            ? $
            : $.set(Phase.Pending()).run(run(action)),

        SettledAction: ($, { phase }) => $.set(phase)
      },
      view: (h, model) =>
        card(h, { className: "w-full" }).children(
          cardHeader(h).children(
            cardTitle(h).children(copy.providerList),
            h.p
              .class("text-sm text-muted-foreground")
              .children(copy.providerListDescription)
          ),
          cardContent(h).children(
            Phase.match(model, {
              Pending: () =>
                h.div
                  .attr("aria-busy", "true")
                  .class("h-12 animate-pulse rounded-md bg-muted"),
              Failed: ({ denied }) =>
                h.div.class("grid gap-3").children(
                  h.p
                    .attr("role", "alert")
                    .children(
                      denied
                        ? copy.providerAccessDenied
                        : copy.providerLoadError
                    ),
                  Button(h, {
                    onPress: requested(ProviderAction.List())
                  }).children(copy.retry)
                ),
              Ready: ({ rows, notice }) =>
                h.div
                  .class("grid gap-5")
                  .children(
                    Option.isSome(notice) &&
                      h.p.attr("role", "status").children(notice.value),
                    register(h),
                    Array.isReadonlyArrayEmpty(rows) &&
                      h.p.children(copy.noProviders),
                    ...Array.map(rows, (provider) => row(h, provider))
                  )
            })
          )
        )
    })

    return Option.some(OrganizationSsoProviders)
  })
}
