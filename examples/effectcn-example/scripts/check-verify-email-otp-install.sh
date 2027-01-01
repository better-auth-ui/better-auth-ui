#!/usr/bin/env bash
set -euo pipefail

app=$(cd -- "$(dirname -- "$0")/.." && pwd)
root=$(cd -- "$app/../.." && pwd)
scratch=$(mktemp -d "${TMPDIR:-/tmp}/effectcn-verify-email-otp-install.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
export BUN_INSTALL_CACHE_DIR="$scratch/bun-cache"
export npm_config_userconfig=/dev/null

# Pack this checkout, not versions from a package registry. Build both packages first.
test -f "$root/packages/core/dist/index.js" || {
  printf '%s\n' 'Build @better-auth-ui/core before running the installed-consumer smoke.' >&2
  exit 1
}
test -f "$root/packages/effect-ui/dist/index.js" && test -f "$root/packages/effect-ui/dist/index.d.ts" || {
  printf '%s\n' 'Run bun nx run @better-auth-ui/effect-ui:build before checking the registry.' >&2
  exit 1
}
(cd "$root/packages/core" && bun --no-env-file pm pack --ignore-scripts --filename "$scratch/core.tgz" --quiet)
(cd "$root/packages/effect-ui" && bun --no-env-file pm pack --ignore-scripts --filename "$scratch/sdk.tgz" --quiet)
node "$app/scripts/build-registry.ts" --local "$scratch/standard-registry"
node "$app/scripts/build-registry.ts" --local "$scratch/direct-registry" --effectcn
node "$app/scripts/check-verify-email-otp-install.ts" "$scratch"
