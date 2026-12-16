import { emailOTPClient } from "better-auth/client/plugins"
import { signUpWithCaptcha } from "../../components/auth/sign-up"
import { makeForgotPassword } from "../../components/auth/forgot-password"
import { emailOtpPlugin } from "../../components/auth/email-otp-plugin"
import { emailOtpWithCaptcha } from "../../components/auth/email-otp/email-otp"
import {
  AuthSettings,
  signUpWithEmailLayer,
  requestPasswordResetLayer,
  requestEntryEmailOtpLayer,
  signInEmailOtpLayer
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Fiber, Layer, Option } from "effect"
import { BrowserHost } from "effect/ui/html"
import {
  captchaBindingFromSettings,
  captchaPlugin,
  captchaSignInFromSettings
} from "../../components/auth/captcha-plugin"

const multiple = document.body.dataset["mode"] === "multiple"
const enabled = document.body.dataset["mode"] === "enabled"

const output = document.createElement("output")
document.body.append(output)
const calls: string[] = []
function record(event: string) {
  calls.push(event)
  output.textContent = calls.join(",")
}

const authClient = createAuthClient({
  plugins: [emailOTPClient()],
  baseURL: "http://127.0.0.1:9",
  fetchOptions: {
    headers: { "x-local": "preserved" },
    customFetchImpl: async (input, init) => {
      const request = new Request(input, init)
      const { headers, url } = request
      const answer = headers.get("x-captcha-response")
      if (multiple) {
        const path = new URL(url).pathname.split("/").at(-1)
        const expected =
          path === "send-verification-otp"
            ? "synthetic-second"
            : "synthetic-first"
        record(path && answer === expected ? path : "wrong challenge")
        return Response.json({ success: true, status: true })
      }
      if (url.includes("/get-session")) {
        record(answer === null ? "session" : "leak")
        return Response.json({
          session: { userId: "local" },
          user: { id: "local" }
        })
      }
      if (
        !url.endsWith("/sign-in/email") ||
        headers.get("x-local") !== "preserved" ||
        !(await request.text()).includes("synthetic@example.test")
      )
        throw new Error("Unexpected request")
      if (!enabled || answer === "synthetic-second") {
        record(answer === null ? "plain" : "accepted")
        return Response.json({ user: { id: "local" } })
      }
      record(answer === "synthetic-first" ? "rejected" : "unexpected")
      return Response.json(
        { code: "INVALID_EMAIL_OR_PASSWORD", message: "Rejected" },
        { status: 401 }
      )
    }
  }
})

const plugin = captchaPlugin({
  render({ element, setToken, clearToken, setReset }) {
    const control = (label: string, click: () => void) => {
      const button = document.createElement("button")
      button.type = "button"
      button.textContent = label
      button.addEventListener("click", click)
      element.append(button)
    }
    control("First", () => {
      setToken("synthetic-first")
    })
    control("Expire", clearToken)
    control("Error", clearToken)
    control("Second", () => {
      setToken("synthetic-second")
    })
    setReset(() => {
      record("reset")
    })
    return () => {
      record("disposed")
    }
  }
})

const plugins = multiple ? [plugin, emailOtpPlugin({ signIn: true })] : [plugin]

const app = Effect.gen(function* () {
  const host = document.querySelector("main")
  if (!host) throw new Error("Missing fixture host")
  if (multiple) {
    const signup = yield* captchaBindingFromSettings
    const link = yield* captchaBindingFromSettings
    const otp = yield* captchaBindingFromSettings
    const other = document.createElement("aside")
    const registration = document.createElement("section")
    document.body.append(other, registration)
    const form = yield* signUpWithCaptcha(signup).signUpWithEmailFromSettings
    if (form.mode !== "legacy") throw new Error("Unexpected detailed command")
    yield* BrowserHost.mountEffect(form.component, {}, registration).pipe(
      Effect.provide(signUpWithEmailLayer(authClient, signup?.take))
    )
    yield* BrowserHost.mountEffect(makeForgotPassword(link), {}, host).pipe(
      Effect.provide(
        requestPasswordResetLayer(
          authClient,
          { redirectTo: "/reset" },
          link?.take
        )
      )
    )
    const maybeEntry = yield* emailOtpWithCaptcha(otp)
    yield* BrowserHost.mountEffect(
      Option.getOrThrow(maybeEntry),
      {},
      other
    ).pipe(
      Effect.provide(
        Layer.merge(
          requestEntryEmailOtpLayer(authClient, otp?.take),
          signInEmailOtpLayer(authClient, otp?.take)
        )
      )
    )
    return yield* Effect.never
  }
  const { SignIn, layer } = yield* captchaSignInFromSettings
  yield* BrowserHost.mountEffect(SignIn, {}, host).pipe(Effect.provide(layer))
  return yield* Effect.never
}).pipe(
  Effect.provide(
    AuthSettings.layer({
      authClient,
      plugins: multiple || enabled ? plugins : []
    })
  ),
  Effect.scoped,
  Effect.runFork
)

document.querySelector("button")?.addEventListener("click", () => {
  Effect.runFork(Fiber.interrupt(app))
})
