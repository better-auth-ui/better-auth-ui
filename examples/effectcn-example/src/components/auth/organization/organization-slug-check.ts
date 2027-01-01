import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"

export const creationSlugFields = {
  hideSlug: Schema.optionalKey(Schema.Boolean),
  organizationOptions: Schema.optionalKey(
    Schema.Struct({
      hideSlug: Schema.optionalKey(Schema.Boolean),
      checkSlug: Schema.optionalKey(Schema.Boolean)
    })
  )
}
const SlugProps = Schema.Struct(creationSlugFields)

export const hidesSlug = ({
  hideSlug,
  organizationOptions
}: typeof SlugProps.Type) => hideSlug ?? organizationOptions?.hideSlug ?? false

export const canCheckSlug = (
  props: typeof SlugProps.Type & {
    readonly disabled?: boolean
    readonly creationEligibility?: { readonly allowed: boolean }
  }
) =>
  !hidesSlug(props) &&
  !props.disabled &&
  props.creationEligibility?.allowed !== false &&
  props.organizationOptions?.checkSlug !== false

export const sanitizeSlug = (value: string) =>
  value.toLowerCase().replaceAll(/[^a-z0-9]+/gu, "-")

export const SlugCheckResult = Schema.Literals([
  "available",
  "taken",
  "unknown",
  "unsupported"
])

export const slugCheckCopy = {
  available: "Slug is available.",
  taken: "That slug is already in use.",
  unknown: "Could not check slug availability."
} satisfies globalThis.Record<
  Exclude<typeof SlugCheckResult.Type, "unsupported">,
  string
>

export const SlugCheck = UiSchema.TaggedEnum({
  Idle: {},
  Checking: {},
  Checked: { result: SlugCheckResult }
})

export class CheckOrganizationSlug extends Command.Service<CheckOrganizationSlug>()(
  "organization/CheckSlug",
  { args: { slug: Schema.String }, success: SlugCheckResult, mode: "switch" }
) {}

export type SlugChecker = (
  slug: string
) => Effect.Effect<typeof SlugCheckResult.Type>

export const slugCheckLayer = (check?: SlugChecker) =>
  CheckOrganizationSlug.toLayer(({ slug }) =>
    check === undefined
      ? Effect.succeed("unsupported" as const)
      : Effect.gen(function* () {
          yield* Effect.sleep("500 millis")
          return yield* check(slug)
        })
  )

const Availability = Schema.Struct({ available: Schema.Boolean })

export const checkFixtureOrganizationSlug: SlugChecker = (slug) =>
  Effect.tryPromise({
    try: async (signal): Promise<typeof SlugCheckResult.Type> => {
      const response = await fetch(
        "/api/auth/organization-settings/check-slug",
        {
          method: "POST",
          credentials: "same-origin",
          redirect: "error",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
          body: JSON.stringify({ slug })
        }
      )
      if (response.status !== 200) {
        await response.body?.cancel()
        return response.status === 404 || response.status === 405
          ? "unsupported"
          : "unknown"
      }
      const body: unknown = await response.json()
      if (!Schema.is(Availability)(body) || Object.keys(body).length !== 1)
        return "unknown"
      return body.available ? "available" : "taken"
    },
    catch: () => "unknown" as const
  }).pipe(Effect.catch(Effect.succeed))
