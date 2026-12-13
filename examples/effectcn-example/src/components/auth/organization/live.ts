import { Effect, Option, Schema } from "effect"
import {
  CreationDenialCodeSchema,
  organizationCommandsLayer,
  OrganizationCreationDisabled,
  OrganizationCreationLimitReached,
  OrganizationInvalidInput,
  OrganizationSignedOut,
  OrganizationSlugTaken,
  type OrganizationSnapshot,
  OrganizationSnapshotSchema,
  OrganizationUnavailable,
  type CreateOrganizationInput,
  type OrganizationFailure,
  type SwitchOrganizationInput
} from "./commands"

import { checkFixtureOrganizationSlug } from "./organization-slug-check"

const endpoint = "/api/auth/organization-settings"
const CreateForbidden = Schema.Struct({ code: CreationDenialCodeSchema })
const creationFailures = {
  ORGANIZATION_CREATION_DISABLED: () => new OrganizationCreationDisabled(),
  ORGANIZATION_LIMIT_REACHED: () => new OrganizationCreationLimitReached()
} satisfies Record<
  typeof CreationDenialCodeSchema.Type,
  () => OrganizationFailure
>

const CreateSlugConflict = Schema.Struct({
  code: Schema.Literal("SLUG_UNAVAILABLE")
})

type Mutation =
  | ({ readonly action: "create" } & CreateOrganizationInput)
  | ({ readonly action: "switch" } & SwitchOrganizationInput)

const request = (mutation?: Mutation) =>
  Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(endpoint, {
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal,
        ...(mutation === undefined
          ? {}
          : {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(mutation)
            })
      })
      if (response.status === 401) return new OrganizationSignedOut()
      if (mutation?.action === "create") {
        if (response.status === 403) {
          const denial: unknown = await response.json()
          return Schema.is(CreateForbidden)(denial)
            ? creationFailures[denial.code]()
            : new OrganizationUnavailable()
        }
        if (response.status === 409) {
          const conflict: unknown = await response.json()
          return Schema.is(CreateSlugConflict)(conflict)
            ? new OrganizationSlugTaken()
            : new OrganizationUnavailable()
        }
        if (response.status === 400 || response.status === 422)
          return new OrganizationInvalidInput()
      }
      if (!response.ok) return new OrganizationUnavailable()
      const payload: unknown = await response.json()
      return Option.getOrElse(
        Schema.decodeUnknownOption(OrganizationSnapshotSchema)(payload),
        () => new OrganizationUnavailable()
      )
    },
    catch: () => new OrganizationUnavailable()
  }).pipe(
    Effect.flatMap(
      (result): Effect.Effect<OrganizationSnapshot, OrganizationFailure> =>
        "_tag" in result ? Effect.fail(result) : Effect.succeed(result)
    )
  )

export const organizationViewLayer = () =>
  organizationCommandsLayer({
    checkSlug: checkFixtureOrganizationSlug,
    read: () => request(),
    create: ({ name, slug, billingCode }) =>
      request({
        action: "create",
        name,
        slug,
        ...(billingCode !== undefined && { billingCode })
      }),
    switchActive: ({ organizationId }) =>
      request({ action: "switch", organizationId })
  })
