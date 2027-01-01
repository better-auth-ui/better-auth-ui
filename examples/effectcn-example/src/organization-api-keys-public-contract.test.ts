import { apiKeyPlugin } from "@better-auth-ui/core/plugins/api-key"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { expect, test, vi } from "vitest"
import {
  configureOrganizationApiKeys,
  type OrganizationKeySettings
} from "./components/auth/organization-api-keys"

const props = {
  organizationId: "team",
  organizationSlug: "friendly",
  className: "custom-card"
}

type ScopedApi = OrganizationKeySettings["client"]["apiKey"]

function fixture(snapshot: ReturnType<OrganizationKeySettings["readAccess"]>) {
  const list = vi
    .fn<ScopedApi["list"]>()
    .mockResolvedValue({ data: { apiKeys: [] }, error: null })
  const settings = {
    organizationId: "team",
    creatorRole: "owner",
    readAccess: () => snapshot,
    options: apiKeyPlugin({
      organization: true,
      localization: {
        noApiKeys: "No hay claves",
        apiKeysDescription: "Claves de la organización"
      }
    }),
    client: {
      apiKey: {
        list,
        create: vi.fn<ScopedApi["create"]>(),
        update: vi.fn<ScopedApi["update"]>(),
        delete: vi.fn<ScopedApi["delete"]>()
      }
    }
  }
  const { OrganizationApiKeys } = configureOrganizationApiKeys(settings)
  return { OrganizationApiKeys, settings, list }
}
const grant = {
  organizationId: "team",
  role: "member",
  read: true,
  create: false,
  update: false,
  delete: false
}

test.each([
  ["pending", "pending", "team", true],
  ["denied", null, "team", false],
  ["read denied", { ...grant, read: false }, "team", false],
  ["foreign snapshot", { ...grant, organizationId: "other" }, "team", false],
  [
    "foreign creator",
    { ...grant, organizationId: "other", role: "owner", read: false },
    "team",
    false
  ],
  ["mismatched mount ID", grant, "other", false],
  ["empty mount ID", grant, "", false]
] as const)(
  "%s never schedules a list",
  (_label, snapshot, organizationId, pending) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { OrganizationApiKeys, list } = fixture(snapshot)
          const play = yield* HtmlPlay.make(OrganizationApiKeys, {
            ...props,
            organizationId
          })
          const status = play.expect(HtmlLocator.role("status"))
          if (pending) {
            yield* status.toHaveAttributes({
              "aria-busy": "true",
              class: /custom-card/u
            })
            yield* play
              .expect(
                Locator.inside(
                  HtmlLocator.role("status"),
                  Locator.and(
                    Locator.className("animate-pulse"),
                    Locator.attr("aria-hidden", "true")
                  )
                )
              )
              .toExist()
          } else {
            yield* status.toBeAbsent()
          }
          yield* play.expect(HtmlLocator.role("button")).toBeAbsent()
          expect(list).not.toHaveBeenCalled()
        })
      ).pipe(Effect.provide(TestHost.layer()))
    )
)

test.each([false, true])("empty body honors create=%s", (create) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { OrganizationApiKeys, settings, list } = fixture({
          ...grant,
          create
        })
        const play = yield* HtmlPlay.make(OrganizationApiKeys, props)
        yield* play
          .expect(
            Locator.and(
              Locator.tag("section"),
              Locator.className("custom-card")
            )
          )
          .toHaveAttribute("data-organization-slug", props.organizationSlug)
        expect(list).toHaveBeenCalledWith(
          expect.objectContaining({
            query: expect.objectContaining({
              organizationId: "team",
              configId: "organization"
            })
          })
        )
        yield* play
          .expect(Locator.text(settings.options.localization.noApiKeys))
          .toExist()
        yield* play
          .expect(
            Locator.text(settings.options.localization.apiKeysDescription)
          )
          .toExist()
        yield* play
          .expect(
            Locator.and(
              HtmlLocator.role("button", {
                name: settings.options.localization.createApiKey
              }),
              Locator.attr("type", "button")
            )
          )
          .toHaveCount(create ? 2 : 0)
        if (create) {
          const name = settings.options.localization.createApiKey
          const createButton = Locator.and(
            HtmlLocator.role("button", { name }),
            Locator.attr("type", "button")
          )
          const body = Locator.inside(
            Locator.tag("section"),
            Locator.tag("div")
          )
          const dialog = HtmlLocator.role("dialog", { name })
          for (const trigger of [
            Locator.inside(body, createButton),
            Locator.and(createButton, Locator.attr("id"))
          ]) {
            yield* play.click(trigger)
            yield* play.expect(dialog).toExist()
            yield* play.click(
              Locator.inside(
                dialog,
                HtmlLocator.role("button", { name: "Cancel" })
              )
            )
            yield* play.expect(dialog).toBeAbsent()
          }
        }
        expect(settings.client.apiKey.create).not.toHaveBeenCalled()
      })
    ).pipe(Effect.provide(TestHost.layer()))
  )
)
