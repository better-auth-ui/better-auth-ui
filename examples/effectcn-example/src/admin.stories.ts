import type { Meta, StoryObj } from "@storybook/html-vite"
import { createAuthClient } from "better-auth/client"
import { adminClient } from "better-auth/client/plugins"
import { Effect } from "effect"
import { BrowserHost } from "effect/ui/html"
import { adminPlugin } from "./components/auth/admin-plugin"
import { makeAdmin } from "./components/auth/admin/admin"
import { adminUsersLayer } from "./components/auth/admin/commands"
import { renderPreviewCanvas } from "./stories/security/preview-canvas"
import "./styles.css"

// The same three synthetic directory entries as the shadcn Authentication helpers story.
const users = [
  {
    name: "Ada Lovelace",
    id: "preview-ada",
    role: "admin",
    email: "ada@example.com",
    createdAt: "2026-01-12T10:30:00Z",
    banned: false,
    emailVerified: true
  },
  {
    name: "Grace Hopper",
    id: "user_admin_grace",
    role: "user",
    email: "grace@example.com",
    createdAt: "2026-02-18T14:00:00Z",
    banned: false,
    emailVerified: true
  },
  {
    name: "Alan Turing",
    id: "user_admin_alan",
    role: "user",
    email: "alan@example.com",
    createdAt: "2026-03-04T09:20:00Z",
    banned: true,
    banReason: "Repeated policy violations",
    emailVerified: false
  }
]
function previewResponse(url: URL) {
  switch (url.pathname.split("/").at(-1) ?? "") {
    case "get-session": {
      return Response.json({
        user: users[0],
        session: { id: "preview-session", userId: "preview-ada" }
      })
    }
    case "has-permission": {
      return Response.json({ success: true })
    }
    case "list-users": {
      return Response.json({ users, total: users.length })
    }
    case "get-user": {
      return Response.json(
        users.find((row) => row.id === url.searchParams.get("id")) ?? null
      )
    }
    case "list-user-sessions": {
      return Response.json({ sessions: [] })
    }
    case "create-user": {
      return Response.json({ user: users[1] })
    }
    default: {
      return Response.json(null)
    }
  }
}
const previewFetch: typeof fetch = (input, init) =>
  Promise.resolve(previewResponse(new URL(new Request(input, init).url)))

type Args = { allowMultipleRoles: boolean }
export default {
  id: "effect-ui-admin",
  title: "Effect UI Kit/Plugins/Authentication helpers",
  args: { allowMultipleRoles: true },
  argTypes: { allowMultipleRoles: { control: "boolean" } },
  parameters: { layout: "fullscreen" }
} satisfies Meta<Args>
export const AdminPreview: StoryObj<Args> = {
  name: "Admin",
  render: ({ allowMultipleRoles }) =>
    renderPreviewCanvas((host) => {
      host.className = "w-full max-w-4xl"
      const config = adminPlugin({
        allowMultipleRoles,
        pageSize: 10,
        showIpAddress: true
      })
      const client = createAuthClient({
        baseURL: "http://localhost",
        plugins: [adminClient()],
        fetchOptions: { customFetchImpl: previewFetch }
      })
      return BrowserHost.mountEffect(
        makeAdmin(config),
        { view: "users" },
        host
      ).pipe(
        Effect.provide(
          adminUsersLayer(
            config,
            () => client,
            () => undefined
          )
        )
      )
    })
}
