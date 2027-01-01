import { Effect } from "effect"
import {
  organizationCommandsLayer,
  OrganizationSlugTaken,
  OrganizationInvalidInput,
  type OrganizationSnapshot
} from "../../components/auth/organization/commands"

export const membershipPreviewSnapshot: OrganizationSnapshot = {
  organizations: [
    { id: "org_acme", name: "Acme Inc.", slug: "acme" },
    { id: "org_globex", name: "Globex Corporation", slug: "globex" },
    { id: "org_initech", name: "Initech", slug: "initech" }
  ],
  activeOrganizationId: "org_acme"
}

function initialSnapshot(
  seed: boolean | OrganizationSnapshot
): OrganizationSnapshot {
  if (typeof seed !== "boolean") return seed
  if (seed) return { organizations: [], activeOrganizationId: null }
  return {
    organizations: [
      { id: "acme", name: "Acme Labs", slug: "acme-labs" },
      { id: "studio", name: "Design Studio", slug: "design-studio" }
    ],
    activeOrganizationId: "acme"
  }
}

export function makeOrganizationStoryLayer(
  seed: boolean | OrganizationSnapshot
) {
  let snapshot = initialSnapshot(seed)
  return organizationCommandsLayer({
    read: () => Effect.sync(() => snapshot),
    create: ({ name, slug }) =>
      Effect.gen(function* () {
        if (snapshot.organizations.some((row) => row.slug === slug))
          return yield* Effect.fail(new OrganizationSlugTaken())
        const id = `preview-${slug}`
        snapshot = {
          organizations: [...snapshot.organizations, { id, name, slug }],
          activeOrganizationId: id
        }
        return snapshot
      }),
    switchActive: ({ organizationId }) =>
      Effect.gen(function* () {
        if (!snapshot.organizations.some((row) => row.id === organizationId))
          return yield* Effect.fail(new OrganizationInvalidInput())
        snapshot = { ...snapshot, activeOrganizationId: organizationId }
        return snapshot
      })
  })
}
