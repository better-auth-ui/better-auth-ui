import {
  magicLinkPlugin,
  type MagicLinkPluginOptions
} from "@better-auth-ui/core/plugins/magic-link"
import { magicLink } from "better-auth/plugins"
import {
  baseAuthViewPaths,
  slugPattern
} from "../src/organization-route-config.ts"

export type FixtureMagicLinkDelivery = {
  readonly email: string
  readonly url: string
}

export type FixtureMagicLinkOptions = MagicLinkPluginOptions & {
  emailAndPasswordEnabled?: boolean
  disableSignUp?: boolean
  receive: (message: FixtureMagicLinkDelivery) => void | Promise<void>
}

export function fixtureMagicLink(
  options: FixtureMagicLinkOptions
): ReturnType<typeof magicLink> {
  return magicLink({
    storeToken: "hashed",
    disableSignUp: options.disableSignUp === true,
    sendMagicLink: async ({ email, url }) => {
      await options.receive({ email, url })
    }
  })
}

export function fixtureMagicLinkDocument(
  options: FixtureMagicLinkOptions,
  emailAndPasswordEnabled: boolean,
  occupied: (string | undefined)[]
) {
  const paths = magicLinkPlugin(options).viewPaths.auth
  const path = paths.magicLink
  const sentPath = paths.magicLinkSent
  if (
    path === sentPath ||
    [path, sentPath].some(
      (segment) =>
        segment.length > 64 ||
        segment.match(slugPattern)?.[0] !== segment ||
        [
          ...Object.values(baseAuthViewPaths),
          "forgot-password",
          "reset-password"
        ].includes(segment) ||
        occupied.includes(`/auth/${segment}`)
    )
  )
    throw new Error("Invalid magic link view path")
  return {
    path,
    sentPath,
    emailAndPasswordEnabled,
    ...(options.localization && { localization: options.localization })
  }
}
