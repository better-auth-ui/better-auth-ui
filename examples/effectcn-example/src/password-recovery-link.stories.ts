import {
  RequestPasswordReset,
  ResetPassword as SdkResetPassword
} from "@better-auth-ui/effect-ui"
import { BrowserHost } from "effect/ui/html"
import type { Meta, StoryObj } from "@storybook/html-vite"
import { Effect, Layer, Redacted } from "effect"
import { ForgotPassword as ForgotPasswordView } from "./components/auth/forgot-password"
import { preview } from "./password-recovery-link-story-render"
import {
  ResetPassword as ResetPasswordView,
  resetPasswordViewLayer
} from "./components/auth/reset-password"
import "./styles.css"

export default {
  id: "effect-ui-kit-auth-password-recovery-link",
  title: "Effect UI Kit/Components/Authentication",
  parameters: { controls: { disable: true } }
} satisfies Meta

export const ForgotPassword: StoryObj = {
  name: "Forgot password",
  render: () =>
    preview((host) =>
      BrowserHost.mount(ForgotPasswordView, {}, host).pipe(
        Layer.provide(
          RequestPasswordReset.toLayer(() => Effect.succeed("acknowledged"))
        )
      )
    )
}

export const ResetPassword: StoryObj = {
  name: "Reset password",
  render: () =>
    preview((host) =>
      BrowserHost.mount(ResetPasswordView, { available: true }, host).pipe(
        Layer.provide(resetPasswordViewLayer(Redacted.make("preview-only"))),
        Layer.provide(SdkResetPassword.toLayer(() => Effect.succeed("reset")))
      )
    )
}
