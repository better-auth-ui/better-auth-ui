import { BrowserHost } from "effect/ui/html"
import type { Meta, StoryObj } from "@storybook/html-vite"
import { Effect, Fiber, Layer } from "effect"
import { UserAvatar as Avatar } from "./components/user/user-avatar"
import {
  UserButton as Button,
  type UserTheme
} from "./components/user/user-button"
import { UserView as View } from "./components/user/user-view"
import "./styles.css"

const user = {
  name: "daveycodez",
  email: "daveycodez@example.com",
  image: new URL("avatars/daveycodez.png", window.location.href).href
}

const tag = "effect-kit-user-preview"

class UserPreview extends HTMLElement {
  connectedCallback() {
    this.dispatchEvent(new Event("preview-connect"))
  }

  disconnectedCallback() {
    this.dispatchEvent(new Event("preview-disconnect"))
  }
}

if (!customElements.get(tag)) {
  customElements.define(tag, UserPreview)
}

function preview(mount: (host: HTMLElement) => Layer.Layer<never>) {
  const canvas = document.createElement("main")
  canvas.className =
    "flex min-h-screen w-full items-center justify-center bg-background px-4 py-6 text-foreground"
  const element = document.createElement(tag)
  element.className = "contents"
  canvas.append(element)

  let stop: (() => void) | undefined
  element.addEventListener("preview-connect", () => {
    const host = document.createElement("div")
    element.replaceChildren(host)

    const fiber = Effect.runFork(Layer.launch(mount(host)))
    stop = () => {
      Effect.runFork(Fiber.interrupt(fiber))
    }
  })

  element.addEventListener("preview-disconnect", () => {
    stop?.()
    stop = undefined
  })

  return canvas
}

export default {
  id: "effect-ui-kit-user",
  title: "Effect UI Kit/Components/User",
  parameters: { controls: { disable: true } }
} satisfies Meta

export const UserAvatar: StoryObj = {
  name: "User avatar",
  render: () => preview((host) => BrowserHost.mount(Avatar, { user }, host))
}

export const AvatarFallback: StoryObj = {
  render: () =>
    preview((host) =>
      BrowserHost.mount(Avatar, { user: { name: user.name } }, host)
    )
}

export const UserButton: StoryObj = {
  name: "User button",
  render: () =>
    preview((host) =>
      BrowserHost.mount(
        Button,
        {
          user,
          settingsHref: "#settings",
          signOutHref: "#sign-out"
        },
        host
      )
    )
}

export const UserView: StoryObj = {
  name: "User view",
  render: () => preview((host) => BrowserHost.mount(View, { user }, host))
}

export const Pending: StoryObj = {
  render: () =>
    preview((host) => BrowserHost.mount(View, { isPending: true }, host))
}

const props = (theme: UserTheme) => ({
  signInHref: "#sign-in",
  signUpHref: "#sign-up",
  theme
})

export const SignedOut: StoryObj = {
  render: () =>
    preview((host) =>
      Layer.effectDiscard(
        Effect.gen(function* () {
          const root = document.documentElement
          const previous = root.dataset["mode"]

          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              if (previous === undefined) {
                delete root.dataset["mode"]
              } else {
                root.dataset["mode"] = previous
              }
            })
          )

          const update = (theme: UserTheme): void => {
            root.dataset["mode"] =
              theme === "system" ? (previous ?? "light") : theme
            button.setProps(props(theme))
          }

          const button = yield* BrowserHost.mountEffect(
            Button,
            props("system"),
            host,
            {
              head: false,
              onEmit: ({ theme }) => {
                update(theme)
              }
            }
          )
        })
      )
    )
}
