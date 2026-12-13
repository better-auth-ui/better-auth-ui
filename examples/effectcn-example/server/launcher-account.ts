import {
  accountSettingsPath,
  handleFixtureAccountSettings
} from "./fixture-account-settings.ts"

export async function launcherAccount(
  request: Request,
  dispatch: (request: Request) => Promise<Response>
): Promise<Response | undefined> {
  const { origin, pathname } = new URL(request.url)
  if (pathname === "/api/auth/sign-out" && request.method === "POST") {
    return dispatch(request)
  }

  if (
    pathname !== accountSettingsPath &&
    !pathname.startsWith(`${accountSettingsPath}/`)
  ) {
    return undefined
  }

  return handleFixtureAccountSettings(request, {
    requestOrigin: origin,
    authOrigin: origin,
    target: pathname,
    emailPolicy: "better-auth",
    provider: {
      dispatch,
      async readSession(headers) {
        const reply = await dispatch(
          new Request(`${origin}/api/auth/get-session?disableRefresh=true`, {
            headers: { cookie: headers.get("cookie") ?? "" },
            signal: request.signal
          })
        )
        const session: unknown = reply.ok ? await reply.json() : null
        return session
      }
    }
  })
}
