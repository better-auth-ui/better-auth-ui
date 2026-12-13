import { hasMemberRole } from "@better-auth-ui/core/plugins/organization"
import type { OrganizationKeyAccess } from "../src/components/auth/organization-api-keys/client.ts"

export const organizationKeyPath =
  "/api/auth/security-settings/organization-api-keys"
type Action = "read" | "create" | "update" | "delete"
type OrganizationProvider = {
  getActiveMemberRole: (input: {
    headers: Headers
    query: { organizationId: string }
  }) => Promise<{ role: string }>
  hasPermission: (input: {
    headers: Headers
    body: { organizationId: string; permissions: { apiKey: [Action] } }
  }) => Promise<{ success: boolean }>
  getApiKey: (input: {
    headers: Headers
    query: { id: string; configId: string }
  }) => Promise<{ referenceId: string; configId: string }>
}
export function hasOrganizationKeyMethods(
  api: object
): api is OrganizationProvider {
  return (
    "getActiveMemberRole" in api &&
    typeof api.getActiveMemberRole === "function" &&
    "hasPermission" in api &&
    typeof api.hasPermission === "function" &&
    "getApiKey" in api &&
    typeof api.getApiKey === "function"
  )
}
export function organizationKeyScope(
  path: string,
  provider: OrganizationProvider
) {
  const [id, suffix, ...rest] = path
    .slice(organizationKeyPath.length + 1)
    .split("/")
  if (
    !path.startsWith(`${organizationKeyPath}/`) ||
    !id ||
    !/^[\w-]{1,128}$/u.test(id) ||
    rest.length > 0 ||
    (suffix !== undefined && suffix !== "access")
  )
    return undefined
  return {
    id,
    path,
    accessOnly: suffix === "access",
    async access(headers: Headers): Promise<OrganizationKeyAccess> {
      const { role } = await provider.getActiveMemberRole({
        headers,
        query: { organizationId: id }
      })
      const can = async (action: Action) =>
        hasMemberRole(role, "owner") ||
        (
          await provider.hasPermission({
            headers,
            body: { organizationId: id, permissions: { apiKey: [action] } }
          })
        ).success
      const [read, create, update, remove] = await Promise.all([
        can("read"),
        can("create"),
        can("update"),
        can("delete")
      ])
      return { organizationId: id, role, read, create, update, delete: remove }
    },
    async contains(headers: Headers, keyId: string) {
      const key = await provider.getApiKey({
        headers,
        query: { id: keyId, configId: "organization" }
      })
      return key.configId === "organization" && key.referenceId === id
    }
  }
}
