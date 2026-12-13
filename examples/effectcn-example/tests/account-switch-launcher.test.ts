import { expect, test } from "vitest"
import { fixture, startExample } from "../server/example"

const renderDocument = () => Promise.resolve('<main id="app"></main>')

test.each([
  {
    label: "loopback",
    options: { enableAccountSettings: true },
    enabled: true
  },
  { label: "no account plugin", options: {}, enabled: false },
  {
    label: "ineligible origin",
    options: {
      enableAccountSettings: true,
      publicOrigin: "http://example.invalid:8080"
    },
    enabled: false
  }
] as const)(
  "only advertises installed device sessions: $label",
  async ({ options, enabled }) => {
    const site = await startExample({
      database: "fixture",
      port: 0,
      renderAccountDocument: renderDocument,
      renderSecurityDocument: renderDocument,
      enableSecuritySettings: true,
      ...options
    })
    try {
      const login = await fetch(`${site.origin}/api/auth/sign-in/email`, {
        method: "POST",
        headers: {
          Origin:
            "publicOrigin" in options ? options.publicOrigin : site.origin,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(fixture),
        redirect: "error"
      })
      expect(login.status).toBe(200)
      const Cookie = login.headers
        .getSetCookie()
        .map((value) => value.split(";", 1)[0])
        .join("; ")
      const paths =
        "publicOrigin" in options
          ? ["/settings/account"]
          : ["/settings/account", "/settings/security"]

      for (const path of paths) {
        const response = await fetch(`${site.origin}${path}`, {
          headers: { Cookie },
          redirect: "error"
        })
        expect(response.status).toBe(200)
        expect(response.headers.get("cache-control")).toBe("no-store")
        const document = await response.text()
        expect(document).toContain("data-account-profile=")
        expect(
          document.match(/data-multi-session-plugin="[^"]*"/gu) ?? []
        ).toStrictEqual(enabled ? ['data-multi-session-plugin="{}"'] : [])
      }
    } finally {
      await site.close()
    }
  }
)
