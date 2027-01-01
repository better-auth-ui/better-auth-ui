import { Effect, Option, Redacted, Schema } from "effect"
import { isEmbeddedOrganizationLogo } from "./logo-image"
import {
  organizationProfileCommandsLayer,
  OrganizationProfileSchema,
  ProfileResult
} from "./profile-commands"

const endpoint = "/api/auth/organization-settings/profile"

type Mutation =
  | {
      readonly action: "update"
      readonly name: string
      readonly slug?: string
      readonly billingCode?: string | null
    }
  | { readonly action: "logo"; readonly logo: string | null }

const request = (organizationId: string, mutation?: Mutation) =>
  Effect.tryPromise({
    try: async (signal) => {
      if (!/^[\w-]{1,128}$/u.test(organizationId))
        return ProfileResult.Unavailable()
      const response = await fetch(
        `${endpoint}/${encodeURIComponent(organizationId)}`,
        {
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
        }
      )
      if (response.status === 401) return ProfileResult.SignedOut()
      if (response.status === 403) return ProfileResult.Forbidden()
      if (response.status === 409 && mutation?.action === "update")
        return ProfileResult.SlugTaken()
      if (response.status === 400 || response.status === 422)
        return ProfileResult.InvalidInput()
      if (!response.ok) return ProfileResult.Unavailable()
      const input: unknown = await response.json()
      const maybeProfile = Schema.decodeUnknownOption(
        OrganizationProfileSchema
      )(input)
      if (
        Option.isNone(maybeProfile) ||
        maybeProfile.value.id !== organizationId
      )
        return ProfileResult.Unavailable()
      const profile = maybeProfile.value
      if (profile.logo !== null && !isEmbeddedOrganizationLogo(profile.logo))
        return ProfileResult.Unavailable()
      if (
        mutation?.action === "update" &&
        mutation.billingCode !== undefined &&
        profile.billingCode !== mutation.billingCode
      )
        return ProfileResult.Unavailable()
      return ProfileResult.Confirmed({ profile: Redacted.make(profile) })
    },
    catch: () => ProfileResult.Unavailable()
  }).pipe(Effect.catch(Effect.succeed))

export const organizationProfileLayer = () =>
  organizationProfileCommandsLayer({
    read: ({ organizationId }) => request(organizationId),
    update: ({ organizationId, name, slug, billingCode }) =>
      request(organizationId, {
        action: "update",
        name,
        ...(slug === undefined ? {} : { slug }),
        ...(billingCode !== undefined && { billingCode })
      }),
    setLogo: ({ organizationId, logo }) => {
      const value = logo === null ? null : Redacted.value(logo)
      return value === null || isEmbeddedOrganizationLogo(value)
        ? request(organizationId, { action: "logo", logo: value })
        : Effect.succeed(ProfileResult.InvalidInput())
    }
  })
