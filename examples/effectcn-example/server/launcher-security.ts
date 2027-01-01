import {
  isRecord,
  fixtureTwoFactorPath
} from "../src/components/auth/security-two-factor/contract.ts"
import {
  handleFixtureSecuritySettings,
  securitySettingsPath
} from "./security-settings.ts"
import {
  handleFixturePersonalApiKeys,
  hasPersonalApiKeyMethods,
  personalApiKeysPath
} from "./security-personal-keys.ts"
import { launcherTwoFactor } from "./launcher-security-mfa.ts"

const routes = new Set([
  "",
  "/accounts",
  "/sessions",
  "/accounts/unlink",
  "/accounts/link",
  "/sessions/revoke",
  "/sessions/revoke-others",
  "/sessions/revoke-all",
  "/password",
  "/password/setup",
  "/password/recovery"
])

type Options = Parameters<typeof handleFixtureSecuritySettings>[1]

function denied(status: number) {
  return Response.json(
    { confirmed: false },
    { status, headers: { "Cache-Control": "no-store" } }
  )
}

export async function launcherSecurity(
  request: Request,
  dispatch: (request: Request) => Promise<Response>,
  api: Options["auth"]
): Promise<Response | undefined> {
  const { origin, pathname, search } = new URL(request.url)
  const mfa = pathname.startsWith(`${fixtureTwoFactorPath}/`)
  if (
    !mfa &&
    pathname !== personalApiKeysPath &&
    (!pathname.startsWith(securitySettingsPath) ||
      !routes.has(pathname.slice(securitySettingsPath.length)))
  ) {
    return undefined
  }
  const cookie = request.headers.get("Cookie") ?? ""
  const readSession = () =>
    api.getSession({
      headers: new Headers({ Cookie: cookie }),
      query: { disableCookieCache: true, disableRefresh: true }
    })
  const options = {
    requestOrigin: origin,
    authOrigin: origin,
    target: pathname + search,
    readSession
  }
  const send = (path: string, body: object) => {
    const headers = new Headers({
      Origin: origin,
      "Content-Type": "application/json"
    })
    if (mfa) {
      // Verification also serves sign-in challenges. Never let enrollment fall back to one.
      const sessionCookies = cookie
        .split(";")
        .filter((part) =>
          /^(?:__Secure-)?better-auth(?:-effect-example)?\.(?:session_token|dont_remember)=/u.test(
            part.trim()
          )
        )
      headers.set("Cookie", sessionCookies.join(";"))
    }
    return dispatch(
      new Request(new URL(`/api/auth/${path}`, origin), {
        method: "POST",
        headers,
        signal: request.signal,
        body: JSON.stringify(body)
      })
    )
  }
  const otp = async (path: string, body: object) => {
    const response = await send(path, body)
    const result: unknown = await response.json()
    return response.ok && isRecord(result) && result["success"] === true
  }
  try {
    if (mfa) {
      const current = await readSession()
      const enabled =
        current &&
        "twoFactorEnabled" in current.user &&
        current.user.twoFactorEnabled === true
      return await launcherTwoFactor(request, {
        current: current && {
          session: current.session,
          user: { id: current.user.id, twoFactorEnabled: enabled === true }
        },
        send
      })
    }
    if (pathname === personalApiKeysPath) {
      if (!hasPersonalApiKeyMethods(api)) {
        return denied(503)
      }
      return await handleFixturePersonalApiKeys(request, {
        ...options,
        auth: api
      })
    }
    return await handleFixtureSecuritySettings(request, {
      ...options,
      auth: api,
      requestRecovery: ({ email, method }) =>
        method === "otp"
          ? otp("email-otp/request-password-reset", { email })
          : Promise.resolve(false),
      firstPassword: {
        scope: "verified-account",
        issue: (_owner, deliver) => deliver(),
        complete: ({ email }, code, password) =>
          otp("email-otp/reset-password", { email, otp: code, password })
      }
    })
  } catch {
    return denied(503)
  }
}
