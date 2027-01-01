import type { ManagementClient } from "../src/components/auth/sso/providers"
import { DatabaseSync } from "node:sqlite"
import { ssoClient } from "@better-auth/sso/client"
import { createAuthClient } from "better-auth/client"
import { organizationClient } from "better-auth/client/plugins"
import { Schema } from "effect"

const Body = Schema.Struct({
  providerId: Schema.optional(Schema.String),
  domain: Schema.optional(Schema.String),
  organizationId: Schema.optional(Schema.String),
  email: Schema.optional(Schema.String),
  callbackURL: Schema.optional(Schema.String)
})

const fail = (status: number) =>
  Response.json({ message: "Unavailable" }, { status })

export function ssoFixture() {
  const db = new DatabaseSync(":memory:")
  db.exec(`CREATE TABLE providers(providerId TEXT PRIMARY KEY,organizationId TEXT,domain TEXT,verified INT);
 INSERT INTO providers VALUES ('work','alpha','work.test',1),('pending','alpha','pending.test',0),('foreign','beta','other.test',1)`)
  const actor = { userId: "alex", organizationId: "alpha", role: "owner" }
  const writes: string[] = []
  const dns = new Set<string>()
  const pending = new Map<string, string>()
  const providerUrl = "https://idp.test/authorize"
  const authClient: ManagementClient = createAuthClient({
    baseURL: "https://app.test",
    disableDefaultFetchPlugins: true,
    plugins: [
      ssoClient({ domainVerification: { enabled: true } }),
      organizationClient()
    ],
    fetchOptions: {
      customFetchImpl: async (input, init) => {
        const request = new Request(input, init)
        const url = new URL(request.url)
        const path = url.pathname.replace("/api/auth/", "")
        const body = Schema.decodeUnknownSync(Schema.fromJsonString(Body))(
          request.body ? await request.text() : "{}"
        )
        if (path === "sign-in/sso") {
          const domain = body.email?.split("@")[1] ?? ""
          if (domain === "offline.test") return fail(503)
          const row = db
            .prepare("SELECT verified FROM providers WHERE domain=?")
            .get(domain)
          if (!row) return fail(404)
          if (!row["verified"]) return fail(401)
          if (!body.callbackURL) return fail(400)
          pending.set(providerUrl, body.callbackURL)
          return Response.json({
            redirect: true,
            url: providerUrl
          })
        }
        if (path === "organization/get-active-member")
          return Response.json({ ...actor, id: "membership" })
        if (actor.role !== "owner" && actor.role !== "admin") return fail(403)
        if (path === "sso/providers")
          return Response.json({
            providers: db
              .prepare("SELECT * FROM providers")
              .all()
              .map((row) => ({
                providerId: row["providerId"],
                domain: row["domain"],
                organizationId: row["organizationId"],
                domainVerified: !!row["verified"],
                type: "oidc",
                issuer: "https://idp.test",
                oidcConfig: { clientIdLastFour: "demo" }
              }))
          })
        const id = body.providerId ?? ""
        if (path === "sso/register") {
          if (body.organizationId !== actor.organizationId) return fail(403)
          db.prepare("INSERT INTO providers VALUES (?,?,?,0)").run(
            id,
            actor.organizationId,
            body.domain ?? ""
          )
        } else {
          const provider = db
            .prepare(
              "SELECT * FROM providers WHERE providerId=? AND organizationId=?"
            )
            .get(id, actor.organizationId)
          if (!provider) return fail(403)
          if (path === "sso/update-provider") {
            db.prepare(
              "UPDATE providers SET domain=?,verified=0 WHERE providerId=?"
            ).run(body.domain ?? "", id)
            if (provider["domain"] !== body.domain) dns.delete(id)
          } else if (path === "sso/delete-provider") {
            db.prepare("DELETE FROM providers WHERE providerId=?").run(id)
            dns.delete(id)
          } else if (path === "sso/request-domain-verification")
            return Response.json({ domainVerificationToken: "synthetic" })
          else if (path === "sso/verify-domain") {
            if (!dns.has(id)) return fail(400)
            db.prepare(
              "UPDATE providers SET verified=1 WHERE providerId=?"
            ).run(id)
          } else return fail(404)
        }
        writes.push(path)
        return Response.json({ success: true })
      }
    }
  })
  return {
    authClient,
    actor,
    dns,
    writes,
    returnFromProvider: (url: string | undefined) => {
      if (!url) return fail(400)
      const target = pending.get(url)
      if (!target) return fail(400)
      pending.delete(url)
      return Response.redirect(target)
    },
    close: () => {
      db.close()
    }
  }
}
