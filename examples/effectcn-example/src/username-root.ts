import { Schema } from "effect"
import { UsernameFieldOptions } from "./components/auth/username-field"
import { usernamePlugin } from "./components/auth/username-plugin"

const configuration = Schema.Union([
  Schema.Literal(false),
  UsernameFieldOptions
])

export function exampleUsernamePlugins(element: HTMLElement) {
  const options = Schema.decodeUnknownSync(configuration)(
    JSON.parse(element.dataset["usernamePlugin"] ?? "{}")
  )
  return options === false ? [] : [usernamePlugin(options)]
}
