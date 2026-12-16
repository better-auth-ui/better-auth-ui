import type { UsernameAuthClient } from "@better-auth-ui/core/plugins/username"
import { createAuthClient } from "better-auth/client"
import { usernameClient } from "better-auth/client/plugins"
import { makeAccountStoryClient } from "../../account-settings-story-client"

export const availableUsername = (username: string) =>
  username.toLowerCase() !== "grace"

function requestedUsername(body: unknown) {
  if (typeof body !== "string") return undefined
  const data: unknown = JSON.parse(body)
  return data &&
    typeof data === "object" &&
    "username" in data &&
    typeof data.username === "string"
    ? data.username
    : undefined
}

export const previewClient: UsernameAuthClient = createAuthClient({
  baseURL: "https://preview.example.test",
  plugins: [usernameClient<{ displayUsername: true }>()],
  fetchOptions: {
    customFetchImpl: (url, init) => {
      const username = requestedUsername(init?.body)
      const endpoint = new URL(url instanceof Request ? url.url : url)
      const response =
        endpoint.pathname.endsWith("/is-username-available") && username
          ? Response.json({ available: availableUsername(username) })
          : Response.json(
              { message: "Not a preview endpoint" },
              { status: 404 }
            )
      return Promise.resolve(response)
    }
  }
})

export function makeProfileClient() {
  const account = makeAccountStoryClient()
  return (path: string, init: RequestInit) => {
    const username = requestedUsername(init.body)
    if (path.endsWith("/profile") && username && !availableUsername(username)) {
      return Promise.resolve(Response.json({ confirmed: false }))
    }
    return account(path, init)
  }
}
