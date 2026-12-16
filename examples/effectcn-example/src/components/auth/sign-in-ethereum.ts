import {
  type AuthSettings,
  type SiweClient,
  signInSiwe
} from "@better-auth-ui/effect-ui"
import { siweAction } from "./siwe-plugin"

function supportsSiwe(client: object): client is SiweClient {
  const api: unknown = Reflect.get(client, "siwe")
  return (
    (typeof api === "function" || (typeof api === "object" && api !== null)) &&
    typeof Reflect.get(api, "nonce") === "function" &&
    typeof Reflect.get(api, "verify") === "function" &&
    typeof Reflect.get(client, "getSession") === "function"
  )
}

export function ethereumFromSettings(settings: AuthSettings["Service"]) {
  const client = settings.authClient
  return siweAction(settings, (input) =>
    supportsSiwe(client)
      ? signInSiwe(client, input)
      : Promise.resolve("Unavailable")
  )
}

export type EthereumAction = ReturnType<typeof ethereumFromSettings>
