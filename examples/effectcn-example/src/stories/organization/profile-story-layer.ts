import { Effect, Redacted } from "effect"
import {
  organizationProfileCommandsLayer,
  ProfileResult,
  type OrganizationProfileData
} from "../../components/auth/organization/profile-commands"

export function makeProfileStoryLayer() {
  let profile: OrganizationProfileData = {
    id: "preview-acme",
    name: "Acme Labs",
    slug: "acme",
    logo: null,
    canUpdate: true
  }
  const confirmed = () =>
    ProfileResult.Confirmed({ profile: Redacted.make(profile) })
  return organizationProfileCommandsLayer({
    read: ({ organizationId }) =>
      Effect.sync(() =>
        organizationId === profile.id
          ? confirmed()
          : ProfileResult.Unavailable()
      ),
    update: ({ organizationId, name, slug }) =>
      Effect.sync(() => {
        if (organizationId !== profile.id) return ProfileResult.Unavailable()
        if (
          !name.trim() ||
          (slug !== undefined && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(slug))
        )
          return ProfileResult.InvalidInput()
        profile = { ...profile, name: name.trim(), slug: slug ?? profile.slug }
        return confirmed()
      }),
    setLogo: ({ organizationId, logo }) =>
      Effect.sync(() => {
        if (organizationId !== profile.id) return ProfileResult.Unavailable()
        profile = {
          ...profile,
          logo: logo === null ? null : Redacted.value(logo)
        }
        return confirmed()
      })
  })
}
