import { checkInstall } from "./check-magic-link-install.ts"

await checkInstall({
  name: "one-tap",
  guideFiles: [
    "lib/auth.ts",
    "lib/auth-client.ts",
    "app-layers.ts",
    "one-tap-views.ts",
    "one-tap-options.ts",
    "lib/auth.ts"
  ],
  diagnosticFiles: ["install-smoke"],
  smoke: `import assert from "node:assert/strict"
import { signInFromSettings } from "@/components/auth/sign-in"
import { signUpWithEmailFromSettings } from "@/components/auth/sign-up"
assert.ok(signInFromSettings)
assert.ok(signUpWithEmailFromSettings)
`
})
