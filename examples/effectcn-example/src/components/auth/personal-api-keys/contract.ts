import { Schema } from "effect"

export const personalApiKeysPath =
  "/api/auth/security-settings/personal-api-keys"
export const personalApiKeyPageSize = 10
export const personalApiKeyNameLimit = 32

export const KeySort = Schema.Literals([
  "createdAt:desc",
  "createdAt:asc",
  "name:asc",
  "name:desc"
])
export const KeyExpiration = Schema.Literals(["30", "90", "never"])
export const KeyRow = Schema.Struct({
  id: Schema.String,
  name: Schema.NullOr(Schema.String),
  mask: Schema.String,
  createdAt: Schema.String,
  expiresAt: Schema.NullOr(Schema.String),
  enabled: Schema.Boolean,
  requestCount: Schema.Number,
  remaining: Schema.NullOr(Schema.Number),
  lastRequest: Schema.NullOr(Schema.String)
})
export const KeyPage = Schema.Struct({
  rows: Schema.Array(KeyRow),
  hasNext: Schema.Boolean
})
