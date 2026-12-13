import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"

const privateText = Schema.Redacted(Schema.String)

export const SecurityAccount = Schema.Struct({
  id: Schema.String,
  providerId: Schema.String,
  displayName: Schema.optionalKey(Schema.String)
})

export const SecuritySession = Schema.Struct({
  id: Schema.String,
  current: Schema.Boolean,
  browser: Schema.String,
  os: Schema.optionalKey(Schema.String),
  mobile: Schema.Boolean,
  createdLabel: Schema.String
})

export const SecurityAccountsResult = UiSchema.TaggedEnum({
  Loaded: {
    email: Schema.NullOr(privateText),
    accounts: Schema.Array(SecurityAccount)
  },
  Unavailable: {},
  ReauthenticationRequired: {}
})

export const SecuritySessionsResult = UiSchema.TaggedEnum({
  Loaded: { sessions: Schema.Array(SecuritySession) },
  Unavailable: {},
  ReauthenticationRequired: {}
})

export const SecurityMutationResult = Schema.Literals([
  "confirmed",
  "unconfirmed",
  "reauthentication-required"
])
export const SecurityPasswordResult = Schema.Literals([
  "confirmed",
  "unconfirmed",
  "compromised",
  "reauthentication-required"
])
export const SecurityLinkResult = Schema.Literals([
  "redirecting",
  "unavailable",
  "unconfirmed",
  "reauthentication-required"
])
export const PasswordResetMethod = Schema.Literals(["link", "otp"])
export const SessionScope = Schema.Literals(["other", "all"])

// Hosts provide these commands with `.toLayer`. Results must be safe projections, never raw auth responses.
export class ReadSecurityAccounts extends Command.Service<ReadSecurityAccounts>()(
  "security/ReadAccounts",
  { success: SecurityAccountsResult }
) {}

export class ReadSecuritySessions extends Command.Service<ReadSecuritySessions>()(
  "security/ReadSessions",
  { success: SecuritySessionsResult }
) {}

export class ChangeSecurityPassword extends Command.Service<ChangeSecurityPassword>()(
  "security/ChangePassword",
  {
    args: {
      currentPassword: privateText,
      newPassword: privateText,
      revokeOtherSessions: Schema.Literal(true)
    },
    success: SecurityPasswordResult
  }
) {}

// Reset target is derived from the authenticated user by the host, not a submitted address.
export class RequestSecurityPasswordReset extends Command.Service<RequestSecurityPasswordReset>()(
  "security/RequestPasswordReset",
  { args: { method: PasswordResetMethod }, success: SecurityMutationResult }
) {}

// A successful provider authorization leaves the UI through the host. Never return an OAuth URL here.
export class LinkSecurityAccount extends Command.Service<LinkSecurityAccount>()(
  "security/LinkAccount",
  {
    args: { providerId: Schema.String },
    success: SecurityLinkResult
  }
) {}

export class UnlinkSecurityAccount extends Command.Service<UnlinkSecurityAccount>()(
  "security/UnlinkAccount",
  { args: { id: Schema.String }, success: SecurityMutationResult }
) {}

export class RevokeSecuritySession extends Command.Service<RevokeSecuritySession>()(
  "security/RevokeSession",
  { args: { id: Schema.String }, success: SecurityMutationResult }
) {}

export class RevokeSecuritySessions extends Command.Service<RevokeSecuritySessions>()(
  "security/RevokeSessions",
  { args: { scope: SessionScope }, success: SecurityMutationResult }
) {}
