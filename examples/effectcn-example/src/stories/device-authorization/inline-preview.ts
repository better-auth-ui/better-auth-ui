import { Deferred, Effect, Fiber } from "effect"
import { createAuthClient } from "better-auth/client"
import { deviceAuthorizationClient } from "better-auth/client/plugins"
import { BrowserHost } from "effect/ui/html"
import { deviceAuthorizationPlugin } from "../../components/auth/device-authorization-plugin"
import {
  makeDeviceAuthorization,
  DeviceEvent
} from "../../components/auth/device-authorization/device-authorization"

export function mountPreview(host: HTMLElement, onReturn: () => void) {
  const client = createAuthClient({
    baseURL: "https://preview.example.test",
    plugins: [deviceAuthorizationClient()],
    fetchOptions: {
      customFetchImpl: (input) => {
        const url = new URL(
          input instanceof Request ? input.url : String(input)
        )
        if (url.pathname.endsWith("/get-session"))
          return Promise.resolve(
            Response.json({
              user: {
                id: "preview",
                name: "Jane Doe",
                email: "jane@example.test"
              },
              session: { id: "session", userId: "preview" }
            })
          )
        if (url.pathname.endsWith("/device"))
          return Promise.resolve(
            Response.json({
              user_code: url.searchParams.get("user_code"),
              status: "pending",
              client_id: "preview"
            })
          )
        return Promise.resolve(Response.json({ success: true }))
      }
    }
  })
  const DeviceAuthorization = makeDeviceAuthorization(
    deviceAuthorizationPlugin(),
    client
  )
  host.className = "flex w-full justify-center"
  return BrowserHost.mountEffect(DeviceAuthorization, {}, host, {
    onEmit: DeviceEvent.match({
      RequestedSignIn: () => undefined,
      RequestedReturn: onReturn
    })
  })
}

export function startPreview(host: HTMLElement) {
  const application = Effect.gen(function* () {
    const returned = yield* Deferred.make<undefined>()
    yield* mountPreview(host, () => {
      Effect.runFork(Deferred.succeed(returned, undefined))
    })
    yield* Deferred.await(returned)
  }).pipe(Effect.scoped, Effect.forever)
  const fiber = Effect.runFork(application)
  return () => {
    Effect.runFork(Fiber.interrupt(fiber))
  }
}
