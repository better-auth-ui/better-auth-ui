import { DatabaseSync } from "node:sqlite"
import { Array } from "effect"

const denied = () => Response.json({ message: "Forbidden" }, { status: 403 })

// Each test binds the authenticated actor independently of the request URL.
export function makeDashBackend(
  actor: string,
  grants: {
    readonly canAudit: boolean
    readonly auditUsers: ReadonlySet<string>
  }
) {
  const db = new DatabaseSync(":memory:")
  db.exec(`
 CREATE TABLE membership(actor TEXT, org TEXT, role TEXT);
 INSERT INTO membership VALUES ('sam','north','member'), ('lee','north','owner'), ('ava','south','admin'), ('outsider','south','member');
 CREATE TABLE audit(actor TEXT,org TEXT,eventType TEXT,createdAt TEXT,eventData TEXT);
 INSERT INTO audit VALUES
 ('sam',NULL,'user_signed_in','2026-05-17T11:24:00Z','{"loginMethod":"passkey"}'),
 ('sam','north','organization_member_added','2026-05-16T09:10:00Z','{"memberName":"Sam"}'),
 ('lee','north','organization_created','2026-05-15T14:20:00Z','{"organizationName":"North"}'),
 ('outsider','south','user_signed_out','2026-05-14T10:15:00Z','{"loginMethod":"password"}');
 `)
  let requests = 0
  const handle = (request: Request) => {
    requests++
    const { pathname, searchParams: params } = new URL(request.url)
    const all = pathname === "/api/auth/events/all-audit-logs"
    if (
      request.method !== "GET" ||
      (!all && pathname !== "/api/auth/events/audit-logs")
    ) {
      return denied()
    }
    const user = params.get("userId")
    const org = params.get("organizationId")
    if (
      !actor ||
      user === "" ||
      org === "" ||
      (!all && user && user !== actor)
    ) {
      return denied()
    }
    // Organization-wide reads use the explicit org role. Global and inspector reads also need an audit grant.
    if (all && (!org || user) && !grants.canAudit) {
      return denied()
    }
    if (all && user && !grants.auditUsers.has(user)) {
      return denied()
    }

    const memberships = db
      .prepare(
        "SELECT org FROM membership WHERE actor=? AND (?=0 OR role IN ('admin','owner')) AND (? IS NULL OR org=?)"
      )
      .all(actor, Number(all), org, org)
    if ((all || org) && Array.isArrayEmpty(memberships)) {
      return denied()
    }
    if (
      all &&
      user &&
      !db
        .prepare(
          "SELECT 1 FROM membership WHERE actor=? AND org IN (SELECT org FROM membership WHERE actor=? AND role IN ('admin','owner') AND (? IS NULL OR org=?))"
        )
        .get(user, actor, org, org)
    ) {
      return denied()
    }
    const limit = Number(params.get("limit") ?? 20)
    const offset = Number(params.get("offset") ?? 0)
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      !Number.isSafeInteger(offset) ||
      offset < 0
    ) {
      return denied()
    }
    const rows = db
      .prepare(`SELECT rowid,createdAt,eventType,eventData FROM audit WHERE
 (?=0 OR org IN (SELECT org FROM membership WHERE actor=? AND role IN ('admin','owner')))
 AND actor=coalesce(?,actor) AND (? IS NULL OR org=?) AND eventType=coalesce(?,eventType)
 AND instr(actor,?)>0 ORDER BY createdAt DESC`)
      .all(
        Number(all),
        actor,
        all ? user : actor,
        org,
        org,
        params.get("eventType"),
        params.get("identifier") ?? ""
      )
    const events = Array.map(rows.slice(offset, offset + limit), (row) => ({
      projectId: "local",
      eventKey: String(row["rowid"]),
      eventType: row["eventType"],
      createdAt: row["createdAt"],
      updatedAt: row["createdAt"],
      eventData: JSON.parse(String(row["eventData"])) as unknown,
      location: { city: "Paris", ipAddress: "192.0.2.10" }
    }))
    return Response.json({ events, limit, offset, total: rows.length })
  }
  return {
    fetch: (input: RequestInfo | URL, init?: RequestInit) =>
      Promise.resolve(handle(new Request(input, init))),
    close: () => {
      db.close()
    },
    get requests() {
      return requests
    }
  }
}
