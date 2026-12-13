import { checkInstall } from "./check-magic-link-install.ts"

await checkInstall({
  name: "api-key",
  guideFiles: [
    "lib/auth.ts",
    "lib/auth-client.ts",
    "app-layers.ts",
    "api-key-expiration.ts",
    "lib/api-key-expiration.ts",
    "api-key-server-default.ts",
    "personal-key-card.ts",
    "organization-key-options.ts",
    "lib/organization-auth.ts",
    "organization-key-card.ts",
    "api-key-configurations.ts"
  ],
  diagnosticFiles: ["app-layers", "personal-key-card", "install-smoke"],
  smoke: `import { authClient as client } from "@/lib/auth-client"
import { apiKeyPlugin, makePersonalApiKeyClientAdapter, makePersonalApiKeys } from "@/components/auth/api-key-plugin"
import { makeApiKeys, type ApiKeysProps } from "@/components/auth/api-keys"
import { ApiKeysEmpty } from "@/components/auth/api-keys-empty"
import { configureOrganizationApiKeys, type OrganizationApiKeysProps } from "@/components/auth/organization-api-keys"
import { makeOrganizationApiKeySettings } from "@/components/auth/organization-api-keys/settings"
import { makeOrganizationApiKeys } from "@/components/auth/organization-api-keys/organization-api-keys"
const options = apiKeyPlugin({organization:true, configurations:[{id:"personal",label:"Personal"},{id:"team",label:"Team",organization:true}]})
const personal = makePersonalApiKeys(makePersonalApiKeyClientAdapter(client, options))
if (!personal) throw new Error("Missing personal API key card")
const allowed = {client, options, organizationId:"org", creatorRole:"owner", readAccess:(organizationId:string)=>({organizationId,role:"owner",read:true,create:true,update:true,delete:true})}
if (!makeOrganizationApiKeySettings(allowed) || !makeOrganizationApiKeys(allowed)) throw new Error("Missing organization API key card")
const apiProps: ApiKeysProps = {className:"custom-card",organizationId:"org",isPending:true,hideCreate:true,hideUpdate:true,hideDelete:true}
const orgProps: OrganizationApiKeysProps = {organizationId:"org",organizationSlug:"org-slug",className:"custom-card"}
const ApiKeys = makeApiKeys({personal:makePersonalApiKeyClientAdapter(client,options),organization:allowed})
const { OrganizationApiKeys } = configureOrganizationApiKeys(allowed)
ApiKeys.init(apiProps)
OrganizationApiKeys.init(orgProps)
ApiKeysEmpty.init({title:"No API keys",description:"No rows"})
const absent = {...allowed, options: undefined}
if (makeOrganizationApiKeySettings(absent) !== null || makeOrganizationApiKeys(absent) !== null)
  throw new Error("Unregistered plugin exposed organization keys")
`
})
