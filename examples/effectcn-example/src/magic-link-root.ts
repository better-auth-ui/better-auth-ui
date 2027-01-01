import { magicLinkLocalization } from "@better-auth-ui/core/plugins/magic-link"
import { Record, Schema } from "effect"
import { slugPattern } from "./organization-route-config"

// Paths and password policy have already been resolved by the serving provider.
const Segment = Schema.String.check(
  Schema.isPattern(slugPattern),
  Schema.isMaxLength(64)
)
const DocumentOptions = Schema.Struct({
  path: Segment,
  sentPath: Segment,
  emailAndPasswordEnabled: Schema.Boolean,
  localization: Schema.optionalKey(
    Schema.Struct(
      Record.map(magicLinkLocalization, () => Schema.optionalKey(Schema.String))
    )
  )
})

export function readMagicLinkDocumentOptions(element: HTMLElement) {
  const marker = element.dataset["magicLinkOptions"]
  return marker === undefined
    ? undefined
    : Schema.decodeUnknownSync(DocumentOptions)(JSON.parse(marker))
}
