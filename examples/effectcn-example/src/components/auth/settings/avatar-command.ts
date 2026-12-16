import { fileToAvatarDataUrl } from "@better-auth-ui/core"
import { Effect, Redacted } from "effect"
import { Command } from "effect/ui"
import { AvatarPreparation, privateFile } from "./shared-definition"

export const avatarMimeTypes = ["image/png", "image/jpeg", "image/webp"]

export const PrepareAccountAvatar = Command.make(
  "account-settings/PrepareAvatar",
  { args: { file: privateFile } },
  ({ file }) =>
    Effect.tryPromise(() => fileToAvatarDataUrl(Redacted.value(file))).pipe(
      Effect.match({
        onSuccess: (image) =>
          AvatarPreparation.Prepared({ image: Redacted.make(image) }),
        onFailure: () => AvatarPreparation.Rejected()
      })
    )
)
