#!/usr/bin/env bash
set -euo pipefail

app=$(cd -- "$(dirname -- "$0")/.." && pwd)
root=$(cd -- "$app/../.." && pwd)
consumer=$(mktemp -d)
trap 'rm -rf -- "$consumer"' EXIT

test -f "$root/packages/effect-ui/dist/index.js" && test -f "$root/packages/effect-ui/dist/index.d.ts" || {
  printf '%s\n' 'Run bun nx run @better-auth-ui/effect-ui:build before checking the registry.' >&2
  exit 1
}
(cd "$root/packages/core" && bun --no-env-file pm pack --ignore-scripts --filename "$consumer/core.tgz" --quiet)
(cd "$root/packages/effect-ui" && bun --no-env-file pm pack --ignore-scripts --filename "$consumer/sdk.tgz" --quiet)
mkdir -p "$consumer/src"
printf '%s\n' '{"name":"effect-ui-registry-check","private":true,"type":"module","dependencies":{"@better-auth-ui/core":"file:./core.tgz","@better-auth-ui/effect-ui":"file:./sdk.tgz","better-auth":"1.7.30","tailwindcss":"4.3.2"},"overrides":{"@better-auth-ui/core":"file:./core.tgz","@better-auth-ui/effect-ui":"file:./sdk.tgz"}}' > "$consumer/package.json"
printf '%s\n' '{"compilerOptions":{"module":"ESNext","moduleResolution":"Bundler","target":"ESNext","strict":true,"exactOptionalPropertyTypes":true,"skipLibCheck":true,"paths":{"@/*":["./src/*"]}}}' > "$consumer/tsconfig.json"
printf '%s\n' '{"$schema":"https://ui.shadcn.com/schema.json","style":"radix-nova","rsc":false,"tsx":true,"tailwind":{"config":"","css":"src/styles.css","baseColor":"neutral","cssVariables":true},"aliases":{"components":"@/components","ui":"@/components/ui","utils":"@/lib/utils","lib":"@/lib","hooks":"@/hooks"}}' > "$consumer/components.json"
printf '%s\n' '@import "tailwindcss";' '@import "./styles/registry/tokens.css";' '@import "./styles/registry/nova.css";' > "$consumer/src/styles.css"
(cd "$consumer" && bun --no-env-file install --ignore-scripts)

item=${1:-}
(cd "$app" && node scripts/build-registry.ts --local "$consumer/registry")
if [[ -z "$item" || "$item" == --auth ]]; then
  name=sign-in
  if [[ "$item" == --auth ]]; then name=auth-view; fi
  item="$consumer/registry/$name.json"
fi
(cd "$app" && bun --no-env-file x --no-install shadcn add "$item" --cwd "$consumer" --yes)
component="$consumer/src/components/auth/sign-in.ts"
style="$consumer/src/components/auth/sign-in.css"
sdk="$consumer/node_modules/@better-auth-ui/effect-ui/dist/index.js"
(cd "$app" && node --input-type=module - "$consumer" <<'JS'
import { Array } from "effect"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { join } from "node:path"

const consumer = process.argv[2]
for (const name of [
  "sign-in", "card", "button", "field", "input", "checkbox", "separator", "cn", "nova"
]) {
  const item = JSON.parse(
    await readFile(join(consumer, "registry", `${name}.json`), "utf8")
  )
  assert.ok(Array.isReadonlyArrayNonEmpty(item.files), name)
  for (const file of item.files) {
    assert.ok(file.target.startsWith("~/src/"), file.target)
    assert.equal(
      await readFile(join(consumer, file.target.slice(2)), "utf8"),
      file.content,
      file.target
    )
  }
}
JS
)
if [[ "$item" == */auth-view.json ]]; then
  cmp "$app/src/components/auth/auth.ts" "$consumer/src/components/auth/auth.ts"
  test ! -e "$consumer/src/components/auth/sign-out.ts"
  tee "$consumer/src/check-auth-view-layer.ts" > /dev/null <<'TS'
import { AuthSettings, SessionStatus, SignInEmail, SignOut } from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Layer, Option } from "effect"
import { authViewLayer } from "./components/auth/auth"

const authClient = createAuthClient()
const authSettings = AuthSettings.layer({ authClient })
const layers = Layer.mergeAll(authViewLayer).pipe(
  Layer.provideMerge(authSettings)
)
await Effect.runPromise(
  Effect.gen(function* () {
    if ((yield* AuthSettings).authClient !== authClient) {
      throw new Error("Expected the shared client")
    }

    if (Option.isNone(yield* Effect.serviceOption(SignInEmail))) {
      throw new Error("Missing SignInEmail")
    }

    if (Option.isSome(yield* Effect.serviceOption(SignOut))) {
      throw new Error("Unexpected SignOut")
    }

    if (Option.isSome(yield* Effect.serviceOption(SessionStatus))) {
      throw new Error("Unexpected SessionStatus")
    }
  }).pipe(Effect.provide(layers))
)
TS
  (cd "$consumer" && bun --no-env-file src/check-auth-view-layer.ts)
  printf '%s\n' 'Auth item installed its required Sign In layer without Sign Out or SessionStatus.'
fi
cp "$sdk" "$consumer/sdk-before.js"
printf '\nexport const locallyEdited = true\n' >> "$component"
printf '\n[data-slot="card"] { outline: 2px solid currentColor; }\n' >> "$style"
cmp "$consumer/sdk-before.js" "$sdk"
rm -- "$consumer/sdk-before.js"
printf '%s\n' '<!doctype html><html lang="en"><title>Installed Sign In check</title><main id="app"></main><script type="module" src="/src/main.ts"></script></html>' > "$consumer/index.html"
printf '%s\n' 'declare module "*.css" {}' > "$consumer/src/assets.d.ts"
entry=sign-in
component_export=SignIn
if [[ "$item" == */auth-view.json ]]; then
  entry=auth
  component_export=Auth
fi
tee "$consumer/src/main.ts" > /dev/null <<TS
import { SignInEmail, SignInOutcome } from "@better-auth-ui/effect-ui"
import { BrowserHost } from "effect/ui/html"
import { Effect, Layer } from "effect"
import { locallyEdited } from "./components/auth/sign-in"
import { $component_export as Entry } from "./components/auth/$entry"
import "./styles.css"
import "./components/auth/sign-in.css"

const host = document.getElementById("app")
if (!host) {
  throw new Error("Missing registry test host")
}
host.dataset["edited"] = globalThis.String(locallyEdited)
const fixture = SignInEmail.toLayer(() =>
  Effect.succeed(SignInOutcome.cases.Rejected.make({ reason: "credentials" }))
)
Effect.runFork(
  Layer.launch(BrowserHost.mount(Entry, {}, host).pipe(Layer.provide(fixture)))
)
TS
(cd "$consumer" && "$root/node_modules/.bin/tsc" --noEmit && bun --no-env-file install --frozen-lockfile --ignore-scripts)
node "$app/scripts/check-installed.ts" "$consumer"
printf '%s\n' 'Installed canonical component and stylesheet; both remain editable independently of the SDK.'
