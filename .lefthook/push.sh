#!/bin/sh
# Git supplies the actual destination for each update, including explicit refspecs.
set -eu
head=$(git rev-parse HEAD)
scratch=$(mktemp -d "$(git rev-parse --absolute-git-dir)/push.XXXXXXXX")
trap 'rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM
while read -r local_ref tip _remote_ref base; do
    case "$tip" in
        ''|*[!0-9a-f]*) echo "Invalid push update" >&2; exit 1 ;;
        *[!0]*) ;;
        *) continue ;;
    esac
    if [ "$(git rev-parse --verify "$tip^{commit}")" != "$head" ]; then
        echo "Check out $local_ref before pushing it." >&2
        exit 1
    fi
    case "$base" in
        ''|*[!0-9a-f]*) echo "Invalid push base" >&2; exit 1 ;;
        *[!0]*) ;;
        *) base=$(git merge-base "$head" origin/HEAD 2>/dev/null || echo new) ;;
    esac
    if git cat-file -e "$base^{commit}" 2>/dev/null; then
        git diff --no-renames --name-only -z "$base" "$head" --
    else
        git ls-tree -r --name-only -z "$head"
    fi
done > "$scratch/paths"
[ -s "$scratch/paths" ] || exit 0

dirty=$(git status --porcelain)
for name in $(git rev-parse --local-env-vars); do unset "$name"; done
if [ -n "$dirty" ]; then
    # Keep staged, unstaged and untracked changes out of the checks.
    git clone --quiet --shared --no-checkout . "$scratch/repo"
    cd "$scratch/repo"
    git checkout --quiet --detach "$head"
    bun install --frozen-lockfile
fi
bunx --no-install lefthook run push-checks --files-from-stdin < "$scratch/paths"
