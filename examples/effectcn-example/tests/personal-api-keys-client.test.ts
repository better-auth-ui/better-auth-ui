import { Effect } from "effect"
import { BrowserHost } from "effect/ui/html"
import { PersonalApiKeys } from "../src/components/auth/personal-api-keys/personal-api-keys"

const root = document.querySelector<HTMLElement>("main")
if (root) {
  Effect.runFork(
    Effect.scoped(
      BrowserHost.mountEffect(PersonalApiKeys, {}, root).pipe(
        Effect.andThen(Effect.never)
      )
    )
  )
}
