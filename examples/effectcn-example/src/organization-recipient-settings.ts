export const localizedOrganizationRecipientAttribute =
  "data-fixture-localized-organization-recipient"

export const invitationRoleLabelsFixtureAttribute =
  "data-fixture-invitation-role-labels"

export const invitationRoleLabelsFixtureOptions = {
  roles: { member: "Member", admin: "Administrador".repeat(12) },
  additionalRoles: { member: "Colaborador", observer: "Observador" }
}

export async function loadLocalizedOrganizationRecipientSettings() {
  const { esES } = await import("@better-auth-ui/locales/es-ES")
  return {
    locale: esES,
    pluginOptions: {
      localization: {
        acceptInvitationDescription:
          "Como {{role}}, puedes unirte a {{organization}}."
      },
      additionalRoles: { member: "Colaborador" }
    }
  }
}
