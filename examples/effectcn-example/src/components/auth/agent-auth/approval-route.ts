type Registration<View> = {
  readonly id: string
  readonly viewPaths: { readonly auth: { readonly agentApproval: string } }
  readonly views: { readonly auth: { readonly agentApproval: View } }
}

type AuthPaths = { readonly signInPath: string; readonly twoFactorPath: string }

function validPath(path: string) {
  return (
    path.startsWith("/") &&
    path
      .slice(1)
      .split("/")
      .every((part) => part.length > 0 && !/[^a-zA-Z0-9_-]/u.test(part))
  )
}

function validTarget(value: string, path: string) {
  if (value.length > 4096 || !value.startsWith(`${path}?`)) return false
  const seen = new Set<string>()
  for (const field of value.slice(path.length + 1).split("&")) {
    const match =
      /^(agent_id|approval_id|code|user_code)=([A-Za-z0-9._~-]{1,1024})$/u.exec(
        field
      )
    if (!match || match[0] !== field || !match[1] || seen.has(match[1]))
      return false
    seen.add(match[1])
  }
  return seen.has("agent_id")
}

/** Bind in the consumer that registers Agent Auth, not the default launcher. */
export function bindAgentApprovalRoute<View>(
  plugin: Registration<View>,
  { signInPath, twoFactorPath }: AuthPaths
) {
  const segment = plugin.viewPaths.auth.agentApproval
  const path = `/auth/${segment}`
  if (
    plugin.id !== "agentAuth" ||
    segment.includes("/") ||
    !validPath(path) ||
    !validPath(signInPath) ||
    !validPath(twoFactorPath) ||
    new Set([path, signInPath, twoFactorPath]).size !== 3
  )
    throw new Error("Invalid Agent Auth route configuration")
  function returnTarget(url: URL, origin: string) {
    const target = url.searchParams.get("redirectTo")
    if (!target || !validTarget(target, path)) return undefined
    const canonical = `${origin}${signInPath}?${new URLSearchParams({ redirectTo: target })}`
    return url.href === canonical ? target : undefined
  }
  return {
    path,
    returnTarget,
    viewFor(url: URL, origin: string) {
      return url.origin === origin &&
        url.href.startsWith(`${origin}/`) &&
        validTarget(url.href.slice(origin.length), path)
        ? plugin.views.auth.agentApproval
        : undefined
    },
    captureSignIn(host: Window) {
      const { location, history } = host
      const origin = location.origin
      let pending = returnTarget(new URL(location.href), origin)
      if (!pending) return undefined
      // Hold the return only in this document. Refresh, back, or abandonment must not replay it.
      history.replaceState(null, "", signInPath)
      const discard = () => {
        pending = undefined
        host.removeEventListener("pagehide", discard)
        host.removeEventListener("popstate", discard)
      }
      host.addEventListener("pagehide", discard)
      host.addEventListener("popstate", discard)
      const canContinue = (from: string) =>
        pending !== undefined && location.href === `${origin}${from}`
      function finish(from: string) {
        const target = pending
        if (!target || !canContinue(from)) return
        discard()
        location.replace(target)
      }
      return {
        signedIn: () => {
          finish(signInPath)
        },
        discard,
        beginChallenge() {
          if (!canContinue(signInPath)) return undefined
          // The host mounts its existing challenge in place: no code in URL, storage, props or events.
          history.replaceState(null, "", twoFactorPath)
          return {
            confirmed: () => {
              finish(twoFactorPath)
            },
            discard
          }
        }
      }
    }
  }
}
