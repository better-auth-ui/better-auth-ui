import { Array, Option } from "effect"

const respond = (value: unknown) => Promise.resolve(Response.json(value))

// Each canvas owns its synthetic accounts. No request reaches the page's origin.
export function makeAccountStoryClient() {
  let active = {
    sessionId: "preview-ada",
    name: "Ada Lovelace",
    username: "ada",
    email: "ada@example.test",
    image: null as string | null,
    emailVerified: true
  }
  let accounts = [
    active,
    {
      sessionId: "preview-grace",
      name: "Grace Hopper",
      username: "grace",
      email: "grace@example.test",
      image: null as string | null,
      emailVerified: true
    }
  ]
  let pendingEmail: string | undefined
  return (path: string, options: RequestInit): Promise<Response> => {
    const action = path.replace(/^\/api\/auth\/account-settings\/?/u, "")
    const body: unknown =
      typeof options.body === "string" ? JSON.parse(options.body) : {}
    if (Array.isReadonlyArrayEmpty(accounts)) {
      return Promise.resolve(
        Response.json({ error: "Signed out" }, { status: 401 })
      )
    }

    if (options.method === "GET" && action === "") {
      const { name, username, email, image, emailVerified } = active
      return respond({
        profile: { name, username, email, image, emailVerified },
        sessions: Array.map(accounts, (a) => ({
          sessionId: a.sessionId,
          name: a.name,
          email: a.email,
          image: a.image,
          active: a === active
        }))
      })
    }
    if (options.method !== "POST" || !body || typeof body !== "object")
      return respond({ confirmed: false })
    switch (action) {
      case "profile": {
        if ("name" in body && typeof body.name === "string")
          active.name = body.name
        if ("username" in body && typeof body.username === "string")
          active.username = body.username
        if (
          "image" in body &&
          (typeof body.image === "string" || body.image === null)
        )
          active.image = body.image
        return respond({ confirmed: true })
      }
      case "email/request": {
        if (!("newEmail" in body) || typeof body.newEmail !== "string")
          return respond({ confirmed: false })
        pendingEmail = body.newEmail
        return respond({ confirmed: true })
      }
      case "email/confirm": {
        if (
          !pendingEmail ||
          !("newEmail" in body) ||
          body.newEmail !== pendingEmail ||
          !("otp" in body) ||
          body.otp !== "123456"
        )
          return respond({ confirmed: false })
        active.email = pendingEmail
        active.emailVerified = true
        pendingEmail = undefined
        return respond({ confirmed: true })
      }
      case "sessions/switch":
      case "sessions/remove": {
        if (!("sessionId" in body)) return respond({ confirmed: false })
        const maybeSelected = Array.findFirst(
          accounts,
          (a) => a.sessionId === body.sessionId
        )
        if (Option.isNone(maybeSelected)) return respond({ confirmed: false })

        const selected = maybeSelected.value
        if (action === "sessions/switch") {
          active = selected
        } else {
          accounts = Array.filter(accounts, (a) => a !== selected)
          const maybeNext = Array.head(accounts)
          if (selected === active && Option.isSome(maybeNext))
            active = maybeNext.value
        }
        pendingEmail = undefined
        return respond({ confirmed: true })
      }
      default: {
        return respond({ confirmed: false })
      }
    }
  }
}
