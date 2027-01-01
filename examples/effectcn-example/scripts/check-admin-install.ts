import { checkInstall } from "./check-magic-link-install.ts"

await checkInstall({
  name: "admin",
  guideFiles: [
    "lib/auth.ts",
    "lib/auth-client.ts",
    "app-layers.ts",
    "admin-users-route.ts",
    "admin-options.ts",
    "stop-impersonating.ts"
  ],
  diagnosticFiles: ["app-layers", "admin-options", "install-smoke"],
  smoke: `import { Option } from "effect"
import { adminPlugin, readAdminMenuItem } from "@/components/auth/admin-plugin"
import { makeAdmin } from "@/components/auth/admin/admin"
const plugin = adminPlugin({ pageSize: 25 })
const Admin = makeAdmin(plugin)
Admin.init({ view: "users" })
if (Option.isSome(readAdminMenuItem({plugins:[plugin]}, null))) throw new Error("Unexpected user menu action")
`
})
