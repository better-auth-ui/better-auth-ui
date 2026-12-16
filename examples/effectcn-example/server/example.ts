import {
  organizationBillingCodeSchema,
  resolveOrganizationBillingCodePolicy,
  type OrganizationBillingCodePolicy
} from "./organization-billing-code.ts"
import {
  fixturePhoneNumber,
  guardFixturePhoneInput,
  isDisposablePhoneVerification,
  isFixturePhonePath,
  isPhoneRemoval,
  seededPhoneNumber,
  type FixturePhoneNumberOptions
} from "./fixture-phone-number.ts"
import {
  phoneNumberDocumentHrefs,
  resolvePhoneNumberDocumentOptions
} from "../src/phone-number-root.ts"
import {
  deviceAuthorizationPlugin,
  deviceAuthorizationLocalization,
  type DeviceAuthorizationPluginOptions
} from "@better-auth-ui/core/plugins/device-authorization"
import { magicLinkLocalization } from "@better-auth-ui/core/plugins/magic-link"
import {
  fixtureMagicLink,
  fixtureMagicLinkDocument,
  type FixtureMagicLinkOptions
} from "./fixture-magic-link.ts"
import {
  disposableEntryEmail,
  emailOtpLoginPath,
  fixtureEmailOtpDocument,
  type FixtureEmailOtpEntry
} from "./fixture-email-otp-entry.ts"
import { fixtureAccountEmailDelivery } from "./fixture-account-email-delivery.ts"
import { createAdaptorServer } from "@hono/node-server"
import {
  usernameLocalization,
  type UsernamePluginOptions
} from "@better-auth-ui/core/plugins/username"
import { betterAuth, type BetterAuthOptions } from "better-auth"
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
  setShouldSkipSessionRefresh
} from "better-auth/api"
import { getMigrations } from "better-auth/db/migration"
import {
  anonymousLocalization,
  type AnonymousPluginOptions
} from "@better-auth-ui/core/plugins/anonymous"
import {
  anonymous,
  lastLoginMethod,
  deviceAuthorization as deviceAuthorizationProvider,
  multiSession,
  organization,
  username
} from "better-auth/plugins"
import {
  createAccessControl,
  type Statements
} from "better-auth/plugins/access"
import { defaultStatements } from "better-auth/plugins/organization/access"
import { Effect, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { AsyncLocalStorage } from "node:async_hooks"
import { once } from "node:events"
import { readFile } from "node:fs/promises"
import { DatabaseSync } from "node:sqlite"
import {
  authRedirectPath as redirectPath,
  fixtureContinuationMeta
} from "../src/auth-redirect.ts"
import {
  invitationSignInHref,
  readInvitationSignInReturn,
  readInvitationTarget
} from "../src/invitation-auth-route.ts"
import {
  addPublicNavigationMarker,
  isPublicNavigationPath,
  publicSignInPath as signInPath,
  publicSignUpPath
} from "../src/public-navigation-meta.ts"
import {
  isCleanPage,
  passwordRecoveryOtpMeta,
  passwordRecoveryOtpPath
} from "../src/password-recovery-otp-route.ts"
import {
  verifyEmailLinkPath,
  verifyEmailLinkStatusMeta,
  type VerifyEmailLinkStatus
} from "../src/verify-email-link-route.ts"
import { openNeon } from "./database.ts"
import { neonOptions } from "./neon-auth.ts"
import { launcherAccount } from "./launcher-account.ts"
import { launcherContext } from "./launcher-context.ts"
import { launcherDelete } from "./launcher-delete.ts"
import { launcherOrganizations } from "./launcher-organizations.ts"
import { launcherTeams } from "./launcher-teams.ts"
import { launcherSecurity } from "./launcher-security.ts"
import {
  createFixtureOrganizationResendInvitation,
  isOrganizationResendInvitationPath,
  prepareInvitationRenewal,
  prepareResendAvailability,
  type ConfirmInvitationDelivery
} from "./organization-resend-invitation.ts"
import {
  createFixtureOrganizationCancelInvitation,
  createInvitationDecisionQueue,
  hasOrganizationCancelInvitationMethods,
  isOrganizationCancelInvitationPath
} from "./organization-cancel-invitation.ts"
import {
  resolveOrganizationCapacityPolicy,
  type OrganizationCapacityPolicy
} from "./organization-capacity-policy.ts"
import {
  resolveOrganizationCreationPolicy,
  type OrganizationCreationPolicy
} from "./organization-creation-policy.ts"
import {
  createFixtureOrganizationDynamicRoleCreate,
  isOrganizationDynamicRoleCreatePath,
  prepareOrganizationDynamicRoleConfirmation,
  requireDynamicRoleCreateMethods
} from "./organization-dynamic-role-create.ts"
import {
  createFixtureOrganizationDynamicRoleDelete,
  isOrganizationDynamicRoleDeletePath,
  prepareOrganizationDynamicRoleDeletion,
  requireDynamicRoleDeleteProvider
} from "./organization-dynamic-role-delete.ts"
import {
  createFixtureOrganizationDynamicRoleDeleteOptions,
  isOrganizationDynamicRoleDeleteOptionsPath
} from "./organization-dynamic-role-delete-options.ts"
import {
  createFixtureOrganizationDynamicRoleEdit,
  isOrganizationDynamicRoleEditPath,
  prepareOrganizationDynamicRoleName,
  requireDynamicRoleEditProvider
} from "./organization-dynamic-role-edit.ts"
import {
  createFixtureOrganizationDynamicRoles,
  isOrganizationDynamicRolesPath,
  requireDynamicRoleProvider
} from "./organization-dynamic-roles.ts"
import {
  createFixtureOrganizationLifecycle,
  hasOrganizationLifecycleMethods,
  isOrganizationLifecycleApiPath
} from "./organization-lifecycle.ts"
import {
  createFixtureOrganizationMemberRemoval,
  hasOrganizationMemberRemovalMethods,
  isOrganizationMemberRemovalPath
} from "./organization-member-removal.ts"
import {
  createFixtureOrganizationMemberRoleUpdate,
  hasOrganizationMemberRoleUpdateMethods,
  isOrganizationMemberRoleUpdatePath
} from "./organization-member-role-update.ts"
import {
  createFixtureOrganizationPeople,
  hasOrganizationPeopleMethods,
  isOrganizationPeopleApiPath
} from "./organization-people.ts"
import {
  createFixtureOrganizationProfile,
  hasOrganizationProfileMethods,
  isOrganizationProfileApiPath
} from "./organization-profile.ts"
import {
  createFixtureOrganizationRecipientInvitations,
  hasOrganizationRecipientMethods,
  isOrganizationRecipientInvitationsPath
} from "./organization-recipient-invitations.ts"
import {
  createFixtureOrganizationSettings,
  hasOrganizationMethods,
  isOrganizationApiPath,
  markOrganizationsEnabled,
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders,
  unavailableOrganizationRoute
} from "./organization-settings.ts"
import {
  createFixtureOrganizationTeamCreate,
  isOrganizationTeamCreatePath,
  prepareOrganizationTeamConfirmation
} from "./organization-team-create.ts"
import {
  createFixtureOrganizationTeamMemberAdd,
  isOrganizationTeamMemberAddPath,
  prepareOrganizationTeamMemberConfirmation
} from "./organization-team-member-add.ts"
import {
  createFixtureOrganizationTeamMemberCandidates,
  isOrganizationTeamMemberCandidatesPath,
  prepareOrganizationTeamMemberCandidates
} from "./organization-team-member-candidates.ts"
import {
  createFixtureOrganizationTeamMemberRemove,
  isOrganizationTeamMemberRemovePath,
  prepareOrganizationTeamMemberRemoval
} from "./organization-team-member-remove.ts"
import {
  createFixtureOrganizationTeamRemoval,
  isOrganizationTeamRemovalPath,
  prepareOrganizationTeamAbsence,
  requireOrganizationTeamRemovalProvider
} from "./organization-team-removal.ts"
import {
  createFixtureOrganizationTeamRename,
  isOrganizationTeamRenamePath,
  prepareOrganizationTeamRenameScope,
  requireOrganizationTeamRenameProvider
} from "./organization-team-rename.ts"
import {
  createFixtureOrganizationTeamRoster,
  isOrganizationTeamRosterPath,
  prepareOrganizationTeamMemberLabel,
  requireOrganizationTeamRosterProvider
} from "./organization-team-roster.ts"
import {
  createFixtureOrganizationTeams,
  isOrganizationTeamsPath,
  requireOrganizationTeamProvider
} from "./organization-teams.ts"
import {
  createFixtureOrganizationUserTeams,
  isOrganizationUserTeamsPath,
  organizationTeamFixtureMethods,
  prepareOrganizationUserTeams
} from "./organization-user-teams.ts"
import {
  createFixtureOrganizationSlugCheck,
  hasOrganizationSlugCheck,
  organizationSlugCheckPath
} from "./organization-slug-check.ts"
import {
  baseAuthViewPaths,
  slugPattern,
  organizationPlugin,
  resolveOrganizationRoutes,
  type OrganizationPluginOptions
} from "../src/organization-route-config.ts"
import { localizedOrganizationRecipientAttribute } from "../src/organization-recipient-settings.ts"
import { OrganizationMemberPageRequestSchema } from "../src/components/auth/organization/people-commands.ts"
import {
  accountSettingsPath,
  type CaptureAccountEmailChangeOtp,
  handleFixtureAccountSettings
} from "./fixture-account-settings.ts"
import {
  type CaptureVerificationLink,
  type FixtureEmailLink,
  fixtureEmailLink
} from "./fixture-email-verification-link.ts"
import {
  type CaptureVerificationOtp,
  fixtureEmailOtp,
  fixtureVerificationResponse,
  sendVerificationPath,
  verifyEmailPath
} from "./fixture-email-verification.ts"
import {
  handleFixturePasswordRecoveryLinkConfirmation as handleRecoveryLinkConfirmation,
  linkRecoveryConfirmationPath
} from "./fixture-password-recovery-link-confirmation.ts"
import {
  createFixturePasswordRecoveryLinkPolicy,
  type FixturePasswordRecoveryLinkPolicy
} from "./fixture-password-recovery-link-policy.ts"
import {
  handleFixturePasswordRecoveryLinkRequest as handleRecoveryLinkRequest,
  linkRecoveryRequestPath
} from "./fixture-password-recovery-link-request.ts"
import {
  type CapturePasswordRecoveryLink,
  fixturePasswordRecoveryLink
} from "./fixture-password-recovery-link.ts"
import {
  type CapturePasswordRecoveryOtp,
  createFirstPasswordPolicy,
  dispatchFixtureRecovery,
  fixturePasswordlessRecoveryEmail,
  fixtureRecoveryApiError,
  fixtureRecoveryEligibility,
  handleFixtureRecovery,
  isRecoveryPath,
  isSignedOutRecoveryRequest,
  prepareRecoveryEligibility
} from "./fixture-password-recovery.ts"

import {
  fixtureSecurityRecovery,
  trackFixtureSecurityRecoveryCapture,
  handleFixtureSecuritySettings,
  securityPagePath,
  securitySettingsPath
} from "./security-settings.ts"

import {
  organizationKeyPath,
  hasOrganizationKeyMethods,
  organizationKeyScope
} from "./organization-api-key-settings.ts"
import {
  handleFixturePersonalApiKeys,
  hasPersonalApiKeyMethods,
  personalApiKeyDisabledPaths,
  personalApiKeysPath
} from "./security-personal-keys.ts"

import {
  fixturePasskeyPlugin,
  fixturePasskeysPath,
  handleFixturePasskeys,
  isFixturePasskeyOrigin
} from "./security-passkeys.ts"
import {
  createFixtureDeleteAccount,
  deleteAccountDisabledPaths,
  deleteAccountPath
} from "./security-delete-account.ts"
import {
  createFixtureTwoFactor,
  type FixtureTwoFactorOptions,
  fixtureTwoFactorPath
} from "./security-two-factor.ts"

export const fixture = {
  name: "Example account",
  email: "synthetic@example.test",
  password: "synthetic-password"
}

export const hostname = "127.0.0.1"
const passwordOnlyViews = new Set([
  publicSignUpPath,
  "/auth/forgot-password",
  "/auth/reset-password",
  "/auth/reset-link-sent"
])
const signOutPath = `/auth/${baseAuthViewPaths.signOut}`
const verifyEmailPage = `/auth/${baseAuthViewPaths.verifyEmail}`
const accountPath = "/settings/account"
const signUpPath = "/sign-up/email"
const usernameAvailabilityPath = "/api/auth/is-username-available"
const signOutAuthPath = "/api/auth/sign-out"
const sessionPath = "/api/auth/get-session"
export const fixtureTwoFactorPage = `/auth/${baseAuthViewPaths.twoFactor}`
const providerTwoFactorPath = "/api/auth/two-factor"
const fixtureOrigin = /^http:\/\/(?:localhost|127\.0\.0\.1):[1-9]\d*$/u
const authCookiePrefix = "better-auth-effect-example"

type AuthSetup = {
  readonly requiredSignupDepartment: boolean
  readonly requireEmailVerification: boolean
  readonly emailAndPasswordEnabled: boolean
  readonly device: { href: string; userCodeLength: number } | undefined
  readonly magicLinkOptions: FixtureMagicLinkOptions | undefined
  readonly emailOtpEntry: FixtureEmailOtpEntry | undefined
  readonly phoneNumberOptions: FixturePhoneNumberOptions | undefined
  readonly anonymousEnabled: boolean
  readonly lastLoginMethodConsent: boolean | undefined
  readonly requireUsernameOnSignup: boolean
  readonly usernameBounds: Pick<
    UsernamePluginOptions,
    "minUsernameLength" | "maxUsernameLength"
  >
  readonly securityEnabled: boolean
  readonly receiveDeleteVerification: StartExampleOptions["receiveDeleteVerification"]
  readonly twoFactorOptions: FixtureTwoFactorOptions | undefined
  readonly organizationsEnabled: boolean
  readonly organizationBillingCode: OrganizationBillingCodePolicy | undefined
  readonly organizationTeamsEnabled: boolean
  readonly organizationTeamAdministrationEnabled: boolean
  readonly maximumTeams: number | undefined
  readonly maximumMembersPerTeam: number | undefined
  readonly organizationDynamicRolesEnabled: boolean
  readonly disableOrganizationDeletion: boolean
  readonly creationPolicy:
    | ReturnType<typeof resolveOrganizationCreationPolicy>
    | undefined
  readonly capacityPolicy: OrganizationCapacityPolicy | undefined
  readonly database: "fixture" | "neon"
  readonly origin: string
  readonly captureVerificationOtp: CaptureVerificationOtp | undefined
  readonly link: FixtureEmailLink | undefined
  readonly capturePasswordRecoveryOtp: CapturePasswordRecoveryOtp | undefined
  readonly capturePasswordRecoveryLink: CapturePasswordRecoveryLink | undefined
  readonly recoveryCompletion: FixturePasswordRecoveryLinkPolicy | undefined
  readonly accountSettings:
    | {
        readonly capture?: CaptureAccountEmailChangeOtp | undefined
        readonly verifyCurrentEmail: boolean
      }
    | undefined
}

const fixtureSecret = Effect.gen(function* () {
  const random = yield* SecureRandom.SecureRandom
  const bytes = yield* random.randomBytes(32)

  return Buffer.from(bytes).toString("hex")
}).pipe(Effect.provide(SecureRandom.layerWebCrypto))

const organizationWithoutSessionRefresh = new AsyncLocalStorage<true>()

async function setupAuth({
  requiredSignupDepartment,
  requireEmailVerification,
  emailAndPasswordEnabled,
  emailOtpEntry,
  magicLinkOptions,
  device,
  phoneNumberOptions,
  anonymousEnabled,
  lastLoginMethodConsent,
  requireUsernameOnSignup,
  usernameBounds,
  securityEnabled,
  receiveDeleteVerification,
  twoFactorOptions,
  organizationsEnabled,
  organizationBillingCode,
  organizationTeamsEnabled,
  organizationTeamAdministrationEnabled,
  maximumTeams,
  maximumMembersPerTeam,
  organizationDynamicRolesEnabled,
  disableOrganizationDeletion,
  creationPolicy,
  capacityPolicy,
  database,
  origin,
  captureVerificationOtp,
  link,
  capturePasswordRecoveryOtp,
  capturePasswordRecoveryLink,
  recoveryCompletion,
  accountSettings
}: AuthSetup) {
  const firstPasswordPolicy =
    database === "fixture" &&
    securityEnabled &&
    emailOtpEntry?.passwordReset === true &&
    emailAndPasswordEnabled &&
    capturePasswordRecoveryOtp
      ? createFirstPasswordPolicy()
      : undefined
  const secret =
    database === "fixture"
      ? Effect.runSync(fixtureSecret)
      : process.env["BETTER_AUTH_SECRET"]
  if (!secret || secret.length < 32) {
    throw new Error(
      "Set a dedicated BETTER_AUTH_SECRET of at least 32 characters."
    )
  }

  const sqlite =
    database === "fixture" ? new DatabaseSync(":memory:") : undefined
  try {
    const disposableOwners = new Set<string>()
    const isDisposableOwner = (id: string) => disposableOwners.has(id)
    const deletion =
      sqlite && securityEnabled
        ? createFixtureDeleteAccount({
            ...(receiveDeleteVerification && {
              receiveVerification: receiveDeleteVerification
            }),
            database: sqlite,
            origin,
            isDisposableOwner
          })
        : undefined
    const twoFactor =
      sqlite && securityEnabled
        ? createFixtureTwoFactor({
            ...twoFactorOptions,
            origin,
            isDisposableOwner
          })
        : undefined
    const recoveryEligible =
      sqlite && (capturePasswordRecoveryOtp || capturePasswordRecoveryLink)
        ? prepareRecoveryEligibility(sqlite)
        : undefined
    const otpRecoveryEnabled = globalThis.Boolean(
      recoveryEligible && capturePasswordRecoveryOtp
    )
    const recoveryLink =
      recoveryEligible && capturePasswordRecoveryLink
        ? fixturePasswordRecoveryLink({
            origin,
            capture: capturePasswordRecoveryLink,
            eligible: recoveryEligible
          })
        : undefined
    const fixtureOrganizations =
      sqlite && organizationsEnabled
        ? organization({
            requireEmailVerificationOnInvitation: true,
            ...(organizationBillingCode && {
              schema: organizationBillingCodeSchema(organizationBillingCode)
            }),
            ...creationPolicy,
            ...capacityPolicy,
            disableOrganizationDeletion,
            ...(organizationDynamicRolesEnabled && {
              ac: createAccessControl<Statements>(defaultStatements),
              dynamicAccessControl: { enabled: true }
            }),
            ...(organizationTeamsEnabled && {
              teams: {
                enabled: true,
                defaultTeam: { enabled: false },
                ...(maximumTeams !== undefined &&
                  maximumTeams > 0 && { maximumTeams }),
                ...(maximumMembersPerTeam !== undefined && {
                  maximumMembersPerTeam
                })
              },
              ...(maximumTeams === 0 && {
                organizationHooks: {
                  // Better Auth treats zero as unlimited. This hook runs after its
                  // current membership, team:create and organization checks.
                  beforeCreateTeam: () =>
                    Promise.reject(
                      new APIError("BAD_REQUEST", {
                        code: "YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_TEAMS",
                        message:
                          "You have reached the team limit for this organization."
                      })
                    )
                }
              })
            })
          })
        : undefined
    const fixturePlugins = () => [
      ...(lastLoginMethodConsent === undefined
        ? []
        : [
            lastLoginMethod({
              cookieName: `${authCookiePrefix}.last_used_login_method`,
              customResolveMethod: ({ path }) =>
                path === "/sign-in/username" ? "username" : null,
              beforeStoreCookie: () => lastLoginMethodConsent
            })
          ]),
      ...(device
        ? [
            deviceAuthorizationProvider({
              verificationUri: device.href,
              userCodeLength: device.userCodeLength,
              validateClient: (id) => id === "effectcn-local"
            })
          ]
        : []),
      ...(magicLinkOptions ? [fixtureMagicLink(magicLinkOptions)] : []),
      ...(phoneNumberOptions ? [fixturePhoneNumber(phoneNumberOptions)] : []),
      ...(anonymousEnabled ? [anonymous()] : []),
      ...(fixtureOrganizations ? [fixtureOrganizations] : []),
      ...(deletion ? [deletion.personalApiKeys] : []),
      ...(twoFactor ? [twoFactor.plugin] : []),
      ...(securityEnabled && isFixturePasskeyOrigin(origin)
        ? [fixturePasskeyPlugin(origin)]
        : []),
      fixtureEmailOtp({
        entry: emailOtpEntry,
        capture: captureVerificationOtp,
        captureRecovery: capturePasswordRecoveryOtp,
        accountSettings
      }),
      ...(accountSettings ? [multiSession()] : []),
      ...(link ? [link.plugin] : []),
      ...(otpRecoveryEnabled && recoveryEligible
        ? [fixtureRecoveryEligibility(recoveryEligible, firstPasswordPolicy)]
        : []),
      ...(recoveryLink ? [recoveryLink.plugin] : []),
      ...(recoveryCompletion ? [recoveryCompletion.plugin] : [])
    ]

    const options = {
      baseURL: origin,
      // Development normally skips rate limiting. Keep the plugin's own rules,
      // scoped to this disposable database without changing sibling endpoints.
      ...(magicLinkOptions && {
        rateLimit: {
          enabled: true,
          storage: "database",
          ...(process.env["NODE_ENV"] !== "production" && {
            customRules: {
              "/sign-in/magic-link": (_req, rule) => rule,
              "/magic-link/verify": (_req, rule) => rule,
              "*": false
            }
          })
        }
      }),
      ...((deletion || fixtureOrganizations) && {
        disabledPaths: [
          ...(deletion
            ? [...personalApiKeyDisabledPaths, ...deleteAccountDisabledPaths]
            : []),
          // Server API calls are still available; no organization plugin route is public.
          ...(fixtureOrganizations
            ? Object.values(fixtureOrganizations.endpoints).flatMap(
                ({ path }) => (path ? [path] : [])
              )
            : [])
        ]
      }),
      ...((deletion || requiredSignupDepartment) && {
        user: {
          ...(deletion && { deleteUser: deletion.deleteUser }),
          ...(requiredSignupDepartment && {
            additionalFields: { department: { type: "string", required: true } }
          })
        }
      }),
      ...((deletion || phoneNumberOptions?.changePhoneNumber) && {
        databaseHooks: {
          user: {
            create: {
              after: (user, ctx) => {
                // The seeded preview and recovery users are created server-side, not by HTTP signup.
                if (ctx?.request && ctx.path === signUpPath)
                  disposableOwners.add(user.id)
                return Promise.resolve()
              }
            }
          }
        }
      }),
      secret,
      database: sqlite ?? (await openNeon(process.env)),
      emailAndPassword: {
        enabled: emailAndPasswordEnabled,
        ...(requireEmailVerification && { requireEmailVerification: true }),
        ...(otpRecoveryEnabled ? { revokeSessionsOnPasswordReset: true } : {}),
        ...(recoveryLink
          ? { sendResetPassword: recoveryLink.sendResetPassword }
          : {})
      },
      ...(otpRecoveryEnabled
        ? { session: { cookieCache: { enabled: false } } }
        : {}),
      ...(otpRecoveryEnabled || recoveryLink || recoveryCompletion
        ? { onAPIError: fixtureRecoveryApiError }
        : {}),
      ...(sqlite
        ? {
            plugins: [username(usernameBounds), ...fixturePlugins()],
            ...(link && { emailVerification: link.emailVerification }),
            ...((emailOtpEntry?.overrideDefaultEmailVerification ||
              requireEmailVerification) && {
              emailVerification: {
                ...link?.emailVerification,
                autoSignInAfterVerification: false,
                sendOnSignUp:
                  emailOtpEntry?.overrideDefaultEmailVerification === true &&
                  emailOtpEntry.sendVerificationOnSignUp === true
              }
            }),
            hooks: {
              // The plugin validates supplied usernames but permits omission.
              before: createAuthMiddleware(async (ctx) => {
                const { path, request } = ctx
                const body: unknown = ctx.body
                if (
                  magicLinkOptions &&
                  path === "/sign-in/magic-link" &&
                  !(
                    typeof body === "object" &&
                    body &&
                    "email" in body &&
                    disposableEntryEmail(body.email)
                  )
                ) {
                  throw new APIError("BAD_REQUEST", {
                    message: "Disposable fixture address required."
                  })
                }
                if (phoneNumberOptions && request) {
                  if (
                    isDisposablePhoneVerification(
                      path,
                      body,
                      phoneNumberOptions
                    ) ||
                    (phoneNumberOptions.changePhoneNumber &&
                      path === "/update-user" &&
                      isPhoneRemoval(body))
                  ) {
                    const session = await getSessionFromCtx(ctx, {
                      disableCookieCache: true,
                      disableRefresh: true
                    })
                    if (!session || !isDisposableOwner(session.user.id))
                      throw new APIError("FORBIDDEN", {
                        message: "Disposable fixture account required."
                      })
                  } else guardFixturePhoneInput(path, body)
                }
                if (organizationWithoutSessionRefresh.getStore()) {
                  // Server provider calls can refresh a session even when their cookies are discarded.
                  await setShouldSkipSessionRefresh(true)
                }
                const input: unknown = body
                if (
                  requireUsernameOnSignup &&
                  path === signUpPath &&
                  (typeof input !== "object" ||
                    input === null ||
                    !("username" in input) ||
                    typeof input.username !== "string" ||
                    !input.username)
                ) {
                  throw new APIError("BAD_REQUEST", {
                    message: "Username is required."
                  })
                }
              })
            }
          }
        : neonOptions(process.env)),
      advanced: {
        cookiePrefix: authCookiePrefix,
        // Better Auth otherwise skips origin validation under the test runner.
        disableOriginCheck: false
      },
      logger: { disabled: true }
    } satisfies BetterAuthOptions
    if (sqlite) {
      const { runMigrations } = await getMigrations(options)
      await runMigrations()
      deletion?.installCleanup()
    }
    const auth = betterAuth(options)
    const organizationDynamicRoleProvider = organizationDynamicRolesEnabled
      ? requireDynamicRoleProvider(auth.api)
      : undefined
    const organizationDynamicRoleCreation =
      sqlite && organizationDynamicRoleProvider
        ? {
            methods: requireDynamicRoleCreateMethods(auth.api),
            confirmRole: prepareOrganizationDynamicRoleConfirmation(sqlite),
            createOrgRole: organizationDynamicRoleProvider.createOrgRole
          }
        : undefined
    const organizationDynamicRoleEditing =
      sqlite && organizationDynamicRoleCreation
        ? {
            provider: requireDynamicRoleEditProvider(auth.api),
            readRoleName: prepareOrganizationDynamicRoleName(sqlite)
          }
        : undefined
    const organizationDynamicRoleDeletion =
      sqlite && organizationDynamicRoleCreation
        ? {
            provider: requireDynamicRoleDeleteProvider(auth.api),
            checks: prepareOrganizationDynamicRoleDeletion(sqlite)
          }
        : undefined
    const organizationTeams =
      sqlite && organizationTeamsEnabled
        ? {
            readTeams: prepareOrganizationUserTeams(sqlite),
            fixture: organizationTeamFixtureMethods(auth.api),
            provider: organizationTeamAdministrationEnabled
              ? requireOrganizationTeamProvider(auth.api)
              : undefined,
            confirmTeam: organizationTeamAdministrationEnabled
              ? prepareOrganizationTeamConfirmation(sqlite)
              : undefined,
            rename: organizationTeamAdministrationEnabled
              ? {
                  updateTeam: requireOrganizationTeamRenameProvider(auth.api),
                  hasScopedTeam: prepareOrganizationTeamRenameScope(sqlite)
                }
              : undefined,
            confirmAssignment: organizationTeamAdministrationEnabled
              ? prepareOrganizationTeamMemberConfirmation(sqlite)
              : undefined,
            readCandidates: organizationTeamAdministrationEnabled
              ? prepareOrganizationTeamMemberCandidates(
                  sqlite,
                  maximumMembersPerTeam
                )
              : undefined,
            memberRemoval: organizationTeamAdministrationEnabled
              ? prepareOrganizationTeamMemberRemoval(sqlite)
              : undefined,
            removal: organizationTeamAdministrationEnabled
              ? {
                  removeTeam: requireOrganizationTeamRemovalProvider(auth.api),
                  isTeamAbsent: prepareOrganizationTeamAbsence(sqlite)
                }
              : undefined,
            roster: organizationTeamAdministrationEnabled
              ? {
                  provider: requireOrganizationTeamRosterProvider(auth.api),
                  memberLabel: prepareOrganizationTeamMemberLabel(sqlite)
                }
              : undefined
          }
        : undefined
    const organizationApi =
      fixtureOrganizations && hasOrganizationMethods(auth.api)
        ? auth.api
        : undefined
    const organizationProfileApi =
      fixtureOrganizations && hasOrganizationProfileMethods(auth.api)
        ? auth.api
        : undefined
    const organizationLifecycleApi =
      fixtureOrganizations && hasOrganizationLifecycleMethods(auth.api)
        ? auth.api
        : undefined
    const organizationPeopleApi =
      fixtureOrganizations && hasOrganizationPeopleMethods(auth.api)
        ? auth.api
        : undefined
    const organizationMemberRemovalApi =
      fixtureOrganizations && hasOrganizationMemberRemovalMethods(auth.api)
        ? auth.api
        : undefined
    const organizationMemberRoleUpdateApi =
      fixtureOrganizations && hasOrganizationMemberRoleUpdateMethods(auth.api)
        ? auth.api
        : undefined
    const organizationCancelInvitationApi =
      fixtureOrganizations && hasOrganizationCancelInvitationMethods(auth.api)
        ? auth.api
        : undefined
    const organizationRecipientApi =
      fixtureOrganizations && hasOrganizationRecipientMethods(auth.api)
        ? auth.api
        : undefined
    if (
      fixtureOrganizations &&
      (!organizationApi ||
        !organizationProfileApi ||
        !organizationLifecycleApi ||
        !organizationPeopleApi ||
        !organizationMemberRemovalApi ||
        !organizationMemberRoleUpdateApi ||
        !organizationCancelInvitationApi ||
        !organizationRecipientApi)
    ) {
      throw new Error("Organization fixture provider is unavailable.")
    }
    const seededDepartment = requiredSignupDepartment
      ? { department: "Preview" }
      : {}
    const departmentLookup =
      sqlite && requiredSignupDepartment
        ? sqlite.prepare("SELECT department FROM user WHERE email = ?")
        : undefined
    if (sqlite) {
      const { internalAdapter } = await auth.$context
      const seeded = emailAndPasswordEnabled
        ? (
            await auth.api.signUpEmail({
              body: {
                ...fixture,
                ...seededDepartment,
                username: "fixture.account"
              }
            })
          ).user
        : await internalAdapter.createUser(
            {
              ...seededDepartment,
              name: fixture.name,
              email: fixture.email,
              emailVerified: false,
              username: "fixture.account"
            },
            {
              method: phoneNumberOptions ? "fixture-phone" : "fixture-email-otp"
            }
          )
      if (phoneNumberOptions) {
        // Only this disposable account starts with a known, unverified number.
        await internalAdapter.updateUser(seeded.id, {
          phoneNumber: seededPhoneNumber
        })
      }
    }
    if (recoveryEligible) {
      // This synthetic user intentionally has no local password credential.
      const { internalAdapter } = await auth.$context
      await internalAdapter.createUser(
        {
          ...seededDepartment,
          name: "Passwordless recovery fixture",
          email: fixturePasswordlessRecoveryEmail,
          emailVerified: false
        },
        { method: "fixture-recovery" }
      )
    }
    return {
      auth,
      readSignupDepartment: departmentLookup
        ? (email: string) => departmentLookup.get(email)?.["department"]
        : undefined,
      firstPasswordPolicy,
      resendAvailability:
        sqlite && fixtureOrganizations
          ? prepareResendAvailability(sqlite)
          : undefined,
      renewInvitation:
        sqlite && fixtureOrganizations
          ? prepareInvitationRenewal(sqlite)
          : undefined,
      organizationTeams,
      organizationDynamicRoleProvider,
      organizationDynamicRoleCreation,
      organizationDynamicRoleEditing,
      organizationDynamicRoleDeletion,
      organizationApi,
      organizationProfileApi,
      organizationLifecycleApi,
      organizationPeopleApi,
      organizationMemberRemovalApi,
      organizationMemberRoleUpdateApi,
      organizationCancelInvitationApi,
      organizationRecipientApi,
      deletion,
      twoFactor,
      otpRecoveryEnabled,
      recoveryLink,
      close: () => sqlite?.close()
    }
  } catch (cause) {
    sqlite?.close()
    throw cause
  }
}

function uniqueCookie(headers: Headers, name: string) {
  const pairs =
    headers
      .get("Cookie")
      ?.split(";")
      .map((part) => part.trim()) ?? []
  const matches = pairs.filter((pair) => pair.startsWith(`${name}=`))
  const pair = matches[0]
  return matches.length === 1 && pair && pair.length > name.length + 1
    ? pair
    : undefined
}

async function readChallengeVerification(
  request: Request,
  kind: "send" | "digits" | "backup"
) {
  if (
    !request.body ||
    request.headers
      .get("Content-Type")
      ?.split(";", 1)[0]
      ?.trim()
      .toLowerCase() !== "application/json"
  ) {
    return undefined
  }
  const reader = request.body.getReader()
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(2000)])
  const cancel = () => {
    void reader.cancel().catch(() => undefined)
  }
  signal.addEventListener("abort", cancel, { once: true })
  const bytes = new Uint8Array(1024)
  let size = 0
  try {
    for (;;) {
      signal.throwIfAborted()
      const part = await reader.read()
      signal.throwIfAborted()
      if (part.done) break
      if (part.value.length > bytes.length - size) return undefined
      bytes.set(part.value, size)
      size += part.value.length
    }
    const body: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size))
    )
    if (!body || typeof body !== "object" || Array.isArray(body))
      return undefined
    if (kind === "send") return Object.keys(body).length === 0 ? {} : undefined
    if (
      Object.keys(body).some(
        (key) => key !== "code" && key !== "trustDevice"
      ) ||
      ("trustDevice" in body && typeof body.trustDevice !== "boolean") ||
      !("code" in body) ||
      typeof body.code !== "string"
    )
      return undefined
    return (kind === "digits" ? /^\d{6}$/u : /^[\w-]{1,128}$/u).test(body.code)
      ? {
          code: body.code,
          ...("trustDevice" in body && { trustDevice: body.trustDevice })
        }
      : undefined
  } catch {
    return undefined
  } finally {
    signal.removeEventListener("abort", cancel)
    cancel()
    reader.releaseLock()
    bytes.fill(0)
  }
}

const readIndex = () =>
  readFile(new globalThis.URL("../dist/index.html", import.meta.url), "utf8")

const privateRecoveryPageHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer"
}

type AccountProfile = {
  emailVerified?: boolean
  name: string
  email: string
  username?: string | null | undefined
  displayUsername?: string | null | undefined
  image?: string | null | undefined
}

function encodeProfile({
  name,
  email,
  username: handle,
  displayUsername,
  image
}: AccountProfile) {
  // Only display fields cross into the local example; never serialize the session.
  return encodeURIComponent(
    JSON.stringify({
      name,
      email,
      ...(handle && { username: handle }),
      ...(displayUsername && { displayUsername }),
      ...(image && { image })
    })
  )
}

function addFixtureContinuationMarker(html: string) {
  const { name, content } = fixtureContinuationMeta
  return html.replace(
    "</head>",
    `<meta name="${name}" content="${content}"></head>`
  )
}

const ListedRecipientInvitations = Schema.Struct({
  invitations: Schema.Array(Schema.Struct({ id: Schema.String }))
})

function invitationPageResponse(status: number, html: string | null = null) {
  return new Response(html, {
    status,
    headers: {
      ...privateOrganizationHeaders,
      ...(html === null ? {} : { "Content-Type": "text/html; charset=utf-8" })
    }
  })
}

export function markTwoFactorViewPath(
  document: string,
  segment: string | undefined
) {
  if (!segment || document.includes("data-two-factor-plugin=")) return document
  return document.replace(
    '<main id="app"',
    `<main id="app" data-two-factor-plugin='${JSON.stringify({ path: segment })}'`
  )
}

export function markAnonymousPlugin(
  document: string,
  options: StartExampleOptions["anonymousOptions"]
) {
  if (!options || document.includes("data-anonymous-plugin=")) return document
  const encoded = encodePluginOptions(options, [
    "localization",
    ...Object.keys(anonymousLocalization)
  ])
  return document.replace(
    '<main id="app"',
    () => `<main id="app" data-anonymous-plugin='${encoded}'`
  )
}

export function markUsernamePlugin(
  document: string,
  options: StartExampleOptions["usernameOptions"]
) {
  if (options === undefined || document.includes("data-username-plugin="))
    return document
  const encoded = encodePluginOptions(options, [
    "displayUsername",
    "isUsernameAvailable",
    "minUsernameLength",
    "maxUsernameLength",
    "usernamePrefix",
    "localization",
    ...Object.keys(usernameLocalization)
  ])
  return document.replace(
    '<main id="app"',
    () => `<main id="app" data-username-plugin='${encoded}'`
  )
}

function encodePluginOptions(options: unknown, keys: string[]) {
  // JSON escapes survive HTML attribute parsing, including localized quotes and ampersands.
  return JSON.stringify(options, keys)
    .replaceAll("&", String.raw`\u0026`)
    .replaceAll("'", String.raw`\u0027`)
    .replaceAll("<", String.raw`\u003c`)
    .replaceAll(">", String.raw`\u003e`)
}

type NavigationDocument = {
  deviceAuthorization?: DeviceAuthorizationPluginOptions | undefined
  magicDocument?: ReturnType<typeof fixtureMagicLinkDocument> | undefined
  emailDocument?: ReturnType<typeof fixtureEmailOtpDocument> | undefined
  phoneDocument?:
    | ReturnType<typeof resolvePhoneNumberDocumentOptions>
    | undefined
  anonymousOptions?: StartExampleOptions["anonymousOptions"]
  usernameOptions?: StartExampleOptions["usernameOptions"]
  twoFactorViewPath?: string | undefined
  profile?: AccountProfile | undefined
  multiSessionEnabled?: boolean
  publicNavigation?: boolean
  organizationOptions?: OrganizationPluginOptions | undefined
}

function markPhoneNumberPlugin(
  document: string,
  options: NavigationDocument["phoneDocument"]
) {
  if (!options || document.includes("data-phone-number-plugin="))
    return document
  const encoded = encodePluginOptions(options, [
    "signIn",
    "path",
    "emailAndPasswordEnabled",
    "changePhoneNumber",
    "passwordSignIn",
    "passwordReset",
    "forgotPasswordPath",
    "resetPasswordPath"
  ])
  return document.replace(
    '<main id="app"',
    () => `<main id="app" data-phone-number-plugin='${encoded}'`
  )
}

function markEmailOtpDocument(
  document: string,
  options: NavigationDocument["emailDocument"]
) {
  if (!options || document.includes("data-email-otp-options=")) return document
  const encoded = encodePluginOptions(options, [
    "path",
    "otpLength",
    "signIn",
    "disableSignUp",
    "emailAndPasswordEnabled",
    "requireEmailVerification",
    "emailVerification",
    "passwordReset",
    "changeEmail",
    "verifyCurrentEmail"
  ])
  return document.replace(
    '<main id="app"',
    () => `<main id="app" data-email-otp-options='${encoded}'`
  )
}

function markMultiSessionPlugin(document: string, enabled = false) {
  if (!enabled || document.includes("data-multi-session-plugin="))
    return document
  return document.replace(
    '<main id="app"',
    '<main id="app" data-multi-session-plugin="{}"'
  )
}

export function decorateNavigationDocument(
  document: string,
  state: NavigationDocument
) {
  let deviceDocument = document
  if (
    state.deviceAuthorization &&
    !document.includes("data-device-authorization=")
  ) {
    const encoded = encodePluginOptions(state.deviceAuthorization, [
      "path",
      "userCodeLength",
      "localization",
      ...Object.keys(deviceAuthorizationLocalization)
    ])
    deviceDocument = document.replace(
      '<main id="app"',
      () => `<main id="app" data-device-authorization='${encoded}'`
    )
  }
  const phoneDocument = markPhoneNumberPlugin(
    markEmailOtpDocument(deviceDocument, state.emailDocument),
    state.phoneDocument
  )
  const magicDocument =
    state.magicDocument && !phoneDocument.includes("data-magic-link-options=")
      ? phoneDocument.replace(
          '<main id="app"',
          () =>
            `<main id="app" data-magic-link-options='${encodePluginOptions(state.magicDocument, ["path", "sentPath", "emailAndPasswordEnabled", "localization", ...Object.keys(magicLinkLocalization)])}'`
        )
      : phoneDocument
  const configured = markUsernamePlugin(
    markAnonymousPlugin(
      markTwoFactorViewPath(magicDocument, state.twoFactorViewPath),
      state.anonymousOptions
    ),
    state.usernameOptions
  )
  const html = state.organizationOptions
    ? markOrganizationsEnabled(configured, state.organizationOptions)
    : configured
  if (state.profile) {
    const encoded = encodeProfile(state.profile)
    return markMultiSessionPlugin(html, state.multiSessionEnabled).replace(
      '<main id="app"',
      () => `<main id="app" data-account-profile="${encoded}"`
    )
  }
  return state.publicNavigation ? addPublicNavigationMarker(html) : html
}

async function assets(
  path: string,
  {
    fixtureMode,
    requiredSignupDepartment,
    renderAuthDocument,
    deviceAuthorization,
    magicDocument,
    emailDocument,
    pluginPage,
    phoneDocument,
    anonymousOptions,
    usernameOptions,
    twoFactorViewPath,
    recoveryAdmitted,
    profile,
    multiSessionEnabled = false,
    publicNavigation,
    organizationOptions
  }: NavigationDocument & {
    readonly fixtureMode: boolean
    readonly requiredSignupDepartment?: boolean
    readonly pluginPage?: boolean
    readonly renderAuthDocument?: StartExampleOptions["renderAuthDocument"]
    readonly recoveryAdmitted?: boolean
  }
) {
  if (
    pluginPage ||
    path === "/" ||
    path === signInPath ||
    (path === passwordRecoveryOtpPath && recoveryAdmitted) ||
    (fixtureMode &&
      (path === signOutPath ||
        path === redirectPath ||
        path === publicSignUpPath ||
        path === verifyEmailPage))
  ) {
    const render =
      fixtureMode &&
      (pluginPage || path === signInPath || path === publicSignUpPath)
        ? (renderAuthDocument ?? readIndex)
        : readIndex
    const document = await render()
    let html = fixtureMode ? addFixtureContinuationMarker(document) : document
    if (requiredSignupDepartment)
      html = html.replace(
        '<main id="app"',
        '<main id="app" data-required-signup-department="true"'
      )
    if (recoveryAdmitted) {
      const { name, content } = passwordRecoveryOtpMeta
      html = html.replace(
        "</head>",
        `<meta name="${name}" content="${content}"></head>`
      )
    }
    return new Response(
      decorateNavigationDocument(html, {
        deviceAuthorization,
        magicDocument,
        emailDocument,
        phoneDocument,
        anonymousOptions,
        usernameOptions,
        twoFactorViewPath,
        profile: path === "/" ? profile : undefined,
        multiSessionEnabled,
        organizationOptions,
        ...(publicNavigation !== undefined && { publicNavigation })
      }),
      {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          ...(pluginPage ||
          emailDocument ||
          path === "/" ||
          publicNavigation !== undefined
            ? { "Cache-Control": "no-store" }
            : {}),
          ...(recoveryAdmitted === undefined && !deviceAuthorization
            ? {}
            : privateRecoveryPageHeaders)
        }
      }
    )
  }
  if (!/^\/assets\/[\w.-]+\.(?:js|css|woff2?)$/u.test(path)) {
    return undefined
  }

  const suffix = path.split(".").at(-1)
  let type: string
  if (suffix === "js") {
    type = "text/javascript"
  } else if (suffix === "css") {
    type = "text/css"
  } else if (suffix === "woff2") {
    type = "font/woff2"
  } else {
    type = "font/woff"
  }

  const body = await readFile(
    new globalThis.URL(`../dist${path}`, import.meta.url)
  ).catch(() => undefined)
  if (!body) {
    return undefined
  }

  return new Response(new Uint8Array(body), {
    headers: { "Content-Type": type }
  })
}

export type StartExampleOptions = {
  deviceAuthorization?: DeviceAuthorizationPluginOptions
  requiredSignupDepartment?: boolean
  magicLinkOptions?: FixtureMagicLinkOptions
  siteMagicLinkDelivery?: FixtureMagicLinkOptions["receive"]
  emailOtpEntry?: FixtureEmailOtpEntry
  phoneNumberOptions?: FixturePhoneNumberOptions
  anonymousOptions?: AnonymousPluginOptions | false
  lastLoginMethodConsent?: boolean
  usernameOptions?: UsernamePluginOptions | false
  readonly confirmInvitationDelivery?: ConfirmInvitationDelivery
  port: number
  database: "fixture" | "neon"
  publicOrigin?: string
  renderAuthDocument?: () => Promise<string>
  renderLauncherDocument?: (path: string) => Promise<string>
  renderAccountDocument?: () => Promise<string>
  renderAdminUsersDocument?: () => Promise<string>
  renderSecurityDocument?: () => Promise<string>
  renderTwoFactorDocument?: (path: string) => Promise<string>
  twoFactorViewPath?: string
  renderOrganizationDocument?: (path: string) => Promise<string>
  organizationOptions?: Omit<
    OrganizationPluginOptions,
    "rolesEnabled" | "teamsEnabled" | "slug"
  >
  organizationMemberPageSize?: number
  localizedOrganizationRecipient?: true
  organizationCreationPolicy?: OrganizationCreationPolicy
  organizationCapacityPolicy?: OrganizationCapacityPolicy
  exposeOrganizationInvitationRoles?: true
  organizationAllowMultipleRoles?: true
  enableOrganizationSettings?: true
  organizationBillingCode?: OrganizationBillingCodePolicy
  enableOrganizationTeams?: true
  enableOrganizationTeamAdministration?: true
  maximumTeams?: number
  maximumMembersPerTeam?: number
  enableOrganizationDynamicRoles?: true
  disableOrganizationDeletion?: boolean
  enableSecuritySettings?: true
  receiveDeleteVerification?: (url: string) => void
  twoFactorOptions?: FixtureTwoFactorOptions
  fixtureHomeProfile?: true
  captureVerificationOtp?: CaptureVerificationOtp
  captureVerificationLink?: CaptureVerificationLink
  capturePasswordRecoveryOtp?: CapturePasswordRecoveryOtp
  capturePasswordRecoveryLink?: CapturePasswordRecoveryLink
  enablePasswordRecoveryLinkCompletion?: boolean
  enableAccountSettings?: true
  verifyCurrentEmail?: boolean
  captureAccountEmailChangeOtp?: CaptureAccountEmailChangeOtp
}

const fixtureCookieHeaders = (request: Request) => {
  const headers = new Headers()
  const cookie = request.headers.get("Cookie")
  if (cookie) headers.set("Cookie", cookie)
  return headers
}

const unavailableHandler = () =>
  Promise.resolve(new Response(null, { status: 503 }))

export async function startExample(options: StartExampleOptions) {
  const {
    anonymousOptions,
    usernameOptions,
    phoneNumberOptions,
    emailOtpEntry
  } = options
  const { publicOrigin, siteMagicLinkDelivery } = options
  const listenerOriginRequested =
    siteMagicLinkDelivery !== undefined &&
    options.port === 0 &&
    /^http:\/\/(?:localhost|127\.0\.0\.1):0$/u.test(publicOrigin ?? "")
  const magicLinkOptions = siteMagicLinkDelivery
    ? { ...options.magicLinkOptions, receive: siteMagicLinkDelivery }
    : options.magicLinkOptions
  if (
    magicLinkOptions &&
    (options.database !== "fixture" ||
      (siteMagicLinkDelivery
        ? !listenerOriginRequested && !fixtureOrigin.test(publicOrigin ?? "")
        : options.publicOrigin !== undefined) ||
      typeof magicLinkOptions.receive !== "function")
  )
    throw new Error(
      "Magic Link requires a direct disposable fixture and a private receiver."
    )
  const requiredSignupDepartment = options.requiredSignupDepartment === true
  if (
    requiredSignupDepartment &&
    (options.database !== "fixture" || options.publicOrigin !== undefined)
  )
    throw new Error(
      "Required signup department needs a direct disposable fixture."
    )
  if (
    emailOtpEntry &&
    (options.database !== "fixture" ||
      options.publicOrigin !== undefined ||
      typeof emailOtpEntry.receive !== "function" ||
      (emailOtpEntry.overrideDefaultEmailVerification &&
        options.captureVerificationLink))
  ) {
    throw new Error(
      "Email OTP entry requires a direct disposable fixture and a private receiver; the OTP override cannot replace a configured link fixture."
    )
  }
  if (
    phoneNumberOptions &&
    (options.database !== "fixture" ||
      (options.publicOrigin !== undefined &&
        !fixtureOrigin.test(options.publicOrigin)))
  ) {
    throw new Error(
      "Phone number options require the disposable loopback fixture."
    )
  }
  if (
    phoneNumberOptions?.passwordReset &&
    !phoneNumberOptions.capturePasswordReset
  ) {
    throw new Error(
      "Phone password recovery requires a private fixture receiver."
    )
  }
  if (
    anonymousOptions &&
    (options.database !== "fixture" ||
      (options.publicOrigin !== undefined &&
        !fixtureOrigin.test(options.publicOrigin)))
  ) {
    throw new Error(
      "Anonymous options require the disposable loopback fixture."
    )
  }
  if (
    usernameOptions !== undefined &&
    (options.database !== "fixture" ||
      (options.publicOrigin !== undefined &&
        !fixtureOrigin.test(options.publicOrigin)))
  ) {
    throw new Error("Username options require the disposable loopback fixture.")
  }
  const usernameBounds = usernameOptions
    ? {
        ...(usernameOptions.minUsernameLength !== undefined && {
          minUsernameLength: usernameOptions.minUsernameLength
        }),
        ...(usernameOptions.maxUsernameLength !== undefined && {
          maxUsernameLength: usernameOptions.maxUsernameLength
        })
      }
    : {}
  const organizationsEnabled = options.enableOrganizationSettings === true
  const organizationBillingCode = resolveOrganizationBillingCodePolicy(
    options.organizationBillingCode
  )
  if (organizationBillingCode !== undefined && !organizationsEnabled) {
    throw new Error(
      "Organization billing code requires the disposable loopback organization fixture."
    )
  }
  const organizationTeamsEnabled = options.enableOrganizationTeams === true
  const organizationTeamAdministrationEnabled =
    options.enableOrganizationTeamAdministration === true
  if (
    organizationTeamAdministrationEnabled &&
    (!organizationTeamsEnabled || !organizationsEnabled)
  ) {
    throw new Error(
      "Team administration requires the disposable organization teams fixture."
    )
  }
  const { maximumTeams, maximumMembersPerTeam } = options
  if (maximumTeams !== undefined) {
    if (!organizationTeamAdministrationEnabled)
      throw new Error(
        "Maximum teams requires the disposable team administration fixture."
      )
    if (!Number.isSafeInteger(maximumTeams) || maximumTeams < 0)
      throw new Error("Maximum teams must be a nonnegative safe integer.")
  }
  if (maximumMembersPerTeam !== undefined) {
    if (!organizationTeamAdministrationEnabled)
      throw new Error(
        "Maximum members per team requires the disposable team administration fixture."
      )
    if (
      !Number.isSafeInteger(maximumMembersPerTeam) ||
      maximumMembersPerTeam < 0
    )
      throw new Error(
        "Maximum members per team must be a nonnegative safe integer."
      )
  }
  const organizationDynamicRolesEnabled =
    options.enableOrganizationDynamicRoles === true
  if (organizationDynamicRolesEnabled && !organizationsEnabled) {
    throw new Error(
      "Organization dynamic roles require the disposable loopback organization fixture."
    )
  }
  if (organizationTeamsEnabled && !organizationsEnabled) {
    throw new Error(
      "Organization teams require the disposable loopback organization fixture."
    )
  }
  const disableOrganizationDeletion =
    options.disableOrganizationDeletion === true
  if (
    organizationsEnabled &&
    (options.database !== "fixture" ||
      (options.publicOrigin !== undefined &&
        !fixtureOrigin.test(options.publicOrigin)))
  ) {
    throw new Error(
      "Organization settings require the disposable loopback fixture."
    )
  }
  const { organizationMemberPageSize } = options
  if (
    organizationsEnabled &&
    organizationMemberPageSize !== undefined &&
    !Schema.is(OrganizationMemberPageRequestSchema.fields.limit)(
      organizationMemberPageSize
    )
  ) {
    throw new Error(
      "Organization member page size must be an integer from 1 to 100."
    )
  }
  const creationPolicy =
    organizationsEnabled && options.organizationCreationPolicy !== undefined
      ? resolveOrganizationCreationPolicy(options.organizationCreationPolicy)
      : undefined
  const capacityPolicy =
    organizationsEnabled && options.organizationCapacityPolicy !== undefined
      ? resolveOrganizationCapacityPolicy(options.organizationCapacityPolicy)
      : undefined
  const { dynamicAccessControl, ...organizationPresentation } =
    options.organizationOptions ?? {}
  const configuredOrganization = organizationsEnabled
    ? organizationPlugin({
        ...organizationPresentation,
        ...(organizationDynamicRolesEnabled && {
          dynamicAccessControl: dynamicAccessControl ?? { permissions: {} }
        })
      })
    : undefined
  const organizationOptions = configuredOrganization && {
    ...configuredOrganization,
    ...(organizationTeamAdministrationEnabled && {
      teamsEnabled: true as const
    })
  }
  const organizationRoutes = resolveOrganizationRoutes(organizationOptions)
  const { acceptInvitationHref } = organizationRoutes
  const twoFactorViewPath = options.twoFactorViewPath
  if (
    twoFactorViewPath !== undefined &&
    (options.database !== "fixture" ||
      twoFactorViewPath.length > 64 ||
      twoFactorViewPath.match(slugPattern)?.[0] !== twoFactorViewPath ||
      (twoFactorViewPath !== baseAuthViewPaths.twoFactor &&
        Object.values<string>(baseAuthViewPaths).includes(twoFactorViewPath)) ||
      `/auth/${twoFactorViewPath}` === acceptInvitationHref)
  )
    throw new Error("Invalid two-factor view path")
  const challengeHref =
    twoFactorViewPath === undefined
      ? fixtureTwoFactorPage
      : `/auth/${twoFactorViewPath}`
  const phoneDocument =
    phoneNumberOptions && resolvePhoneNumberDocumentOptions(phoneNumberOptions)
  const phoneHrefs = phoneNumberDocumentHrefs(phoneDocument)
  const emailAndPasswordEnabled =
    phoneNumberOptions?.emailAndPasswordEnabled !== false &&
    emailOtpEntry?.emailAndPasswordEnabled !== false &&
    magicLinkOptions?.emailAndPasswordEnabled !== false
  if (phoneDocument && !emailAndPasswordEnabled)
    phoneDocument.emailAndPasswordEnabled = false
  const requireEmailVerification =
    emailAndPasswordEnabled && emailOtpEntry?.requireEmailVerification === true
  const emailDocument =
    emailOtpEntry &&
    fixtureEmailOtpDocument(emailOtpEntry, {
      requireEmailVerification,
      emailAndPasswordEnabled,
      passwordReset:
        emailOtpEntry.passwordReset === true &&
        !!options.capturePasswordRecoveryOtp &&
        emailAndPasswordEnabled,
      changeEmail: options.enableAccountSettings === true,
      verifyCurrentEmail:
        options.enableAccountSettings === true &&
        options.verifyCurrentEmail === true
    })
  const emailHref = emailDocument && `/auth/${emailDocument.path}`
  const magicDocument =
    magicLinkOptions &&
    fixtureMagicLinkDocument(magicLinkOptions, emailAndPasswordEnabled, [
      ...passwordOnlyViews,
      challengeHref,
      acceptInvitationHref,
      emailHref,
      ...phoneHrefs
    ])
  const magicHrefs = magicDocument
    ? [magicDocument.path, magicDocument.sentPath].map(
        (segment) => `/auth/${segment}`
      )
    : []
  const registration =
    options.deviceAuthorization &&
    deviceAuthorizationPlugin(options.deviceAuthorization)
  const device = registration && {
    href: `/auth/${registration.viewPaths.auth.deviceAuthorization}`,
    userCodeLength: registration.userCodeLength
  }
  if (device) {
    const segment = registration.viewPaths.auth.deviceAuthorization
    if (
      options.database !== "fixture" ||
      (publicOrigin !== undefined &&
        !listenerOriginRequested &&
        !fixtureOrigin.test(publicOrigin)) ||
      segment.length > 64 ||
      segment.match(slugPattern)?.[0] !== segment ||
      Object.values<string>(baseAuthViewPaths).includes(segment) ||
      [
        ...passwordOnlyViews,
        challengeHref,
        acceptInvitationHref,
        emailHref,
        ...phoneHrefs,
        ...magicHrefs
      ].includes(device.href) ||
      device.userCodeLength < 6 ||
      device.userCodeLength > 16 ||
      !emailAndPasswordEnabled
    )
      throw new Error("Invalid device authorization configuration")
  }
  if (
    emailHref &&
    [challengeHref, acceptInvitationHref, ...phoneHrefs].includes(emailHref)
  )
    throw new Error("Invalid email OTP view path")
  if (
    phoneHrefs.some(
      (href) => href === challengeHref || href === acceptInvitationHref
    )
  ) {
    throw new Error("Invalid phone-number view path")
  }
  let handle: (
    request: globalThis.Request,
    requestTarget: string | undefined
  ) => Promise<Response> = unavailableHandler
  const server = createAdaptorServer({
    overrideGlobalObjects: false,
    fetch: (request, bindings) => handle(request, bindings.incoming.url)
  })
  const closeServer = () =>
    new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) reject(error)
        else resolve()
      })
    })
  server.listen(options.port, hostname)
  await once(server, "listening")
  const address = server.address()
  if (!address || typeof address === "string") {
    throw new Error("Missing HTTP listener")
  }

  const origin = `http://${hostname}:${globalThis.String(address.port)}`
  const fixtureMode = options.database === "fixture"
  const directFixture = fixtureMode && options.publicOrigin === undefined
  const authOrigin =
    listenerOriginRequested && publicOrigin
      ? publicOrigin.replace(/:0$/u, `:${address.port}`)
      : (publicOrigin ?? origin)
  const securityEnabled =
    fixtureMode &&
    options.enableSecuritySettings === true &&
    fixtureOrigin.test(authOrigin)
  const accountSettings =
    fixtureMode &&
    options.enableAccountSettings === true &&
    (/^http:\/\/127\.0\.0\.1:\d+$/u.test(authOrigin) ||
      isFixturePasskeyOrigin(authOrigin))
      ? {
          ...fixtureAccountEmailDelivery(options.captureAccountEmailChangeOtp),
          verifyCurrentEmail: options.verifyCurrentEmail === true
        }
      : undefined
  const multiSessionEnabled = accountSettings !== undefined
  const link =
    directFixture && options.captureVerificationLink
      ? fixtureEmailLink(origin, options.captureVerificationLink)
      : undefined
  try {
    const recoveryCompletion =
      directFixture && options.enablePasswordRecoveryLinkCompletion === true
        ? createFixturePasswordRecoveryLinkPolicy()
        : undefined
    const {
      auth,
      firstPasswordPolicy,
      organizationTeams,
      organizationDynamicRoleProvider,
      organizationDynamicRoleCreation,
      organizationDynamicRoleEditing,
      organizationDynamicRoleDeletion,
      organizationApi,
      organizationProfileApi,
      organizationLifecycleApi,
      organizationPeopleApi,
      organizationMemberRemovalApi,
      organizationMemberRoleUpdateApi,
      organizationCancelInvitationApi,
      organizationRecipientApi,
      renewInvitation,
      resendAvailability,
      close,
      deletion,
      twoFactor,
      otpRecoveryEnabled,
      recoveryLink,
      readSignupDepartment
    } = await setupAuth({
      requiredSignupDepartment,
      requireEmailVerification,
      emailAndPasswordEnabled,
      emailOtpEntry,
      magicLinkOptions,
      device,
      phoneNumberOptions,
      anonymousEnabled: !!anonymousOptions,
      lastLoginMethodConsent: options.lastLoginMethodConsent,
      requireUsernameOnSignup: usernameOptions !== false,
      usernameBounds,
      securityEnabled,
      receiveDeleteVerification: options.receiveDeleteVerification,
      twoFactorOptions: options.twoFactorOptions,
      organizationsEnabled,
      organizationBillingCode,
      organizationTeamsEnabled,
      organizationTeamAdministrationEnabled,
      maximumTeams,
      maximumMembersPerTeam,
      organizationDynamicRolesEnabled,
      disableOrganizationDeletion,
      creationPolicy,
      capacityPolicy,
      database: options.database,
      origin: authOrigin,
      accountSettings,
      captureVerificationOtp: options.captureVerificationOtp,
      link,
      capturePasswordRecoveryOtp:
        directFixture && options.capturePasswordRecoveryOtp
          ? trackFixtureSecurityRecoveryCapture(
              "otp",
              options.capturePasswordRecoveryOtp
            )
          : undefined,
      capturePasswordRecoveryLink:
        directFixture && options.capturePasswordRecoveryLink
          ? trackFixtureSecurityRecoveryCapture(
              "link",
              options.capturePasswordRecoveryLink
            )
          : undefined,
      recoveryCompletion
    })

    const requestRecovery = fixtureSecurityRecovery({
      origin: authOrigin,
      authCookiePrefix,
      ...(otpRecoveryEnabled && {
        otp: (input: Request) => auth.handler(input)
      }),
      ...(recoveryLink && {
        link: (input: Request) =>
          recoveryLink.dispatch(() => auth.handler(input))
      })
    })

    const verificationPage = async (request: globalThis.Request) => {
      // Read live provider state; never use its cookie cache or refresh the session.
      const session = await auth.api
        .getSession({
          headers: request.headers,
          query: { disableCookieCache: true, disableRefresh: true }
        })
        .catch(() => null)
      const verified: unknown =
        session?.session.userId === session?.user.id
          ? session?.user.emailVerified
          : undefined
      let status: VerifyEmailLinkStatus = "unavailable"
      if (typeof verified === "boolean") {
        status = verified ? "verified" : "unverified"
      }
      const marker = `<meta name="${verifyEmailLinkStatusMeta}" content="${status}">`
      const html = (await readIndex()).replace("</head>", `${marker}</head>`)
      return new Response(html, {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer"
        }
      })
    }

    const allowPublicNavigation = fixtureMode && !otpRecoveryEnabled
    const readNavigationSession = (headers: Headers) =>
      auth.api.getSession({
        headers,
        query: { disableCookieCache: true, disableRefresh: true }
      })
    const projectsHome =
      fixtureMode &&
      (options.publicOrigin === undefined ||
        (options.fixtureHomeProfile === true &&
          /^http:\/\/127\.0\.0\.1:\d+$/u.test(options.publicOrigin)))
    const readNavigationDocument = async (
      headers: Headers,
      {
        home,
        publicPage
      }: { readonly home: boolean; readonly publicPage: boolean }
    ): Promise<NavigationDocument> => {
      const session = await readNavigationSession(headers)
      return {
        magicDocument,
        emailDocument,
        phoneDocument,
        anonymousOptions,
        usernameOptions,
        ...(home &&
          projectsHome &&
          session &&
          session.session.userId === session.user.id && {
            multiSessionEnabled,
            profile: { name: session.user.name, email: session.user.email }
          }),
        ...(publicPage && { publicNavigation: session === null }),
        organizationOptions:
          session && session.session.userId === session.user.id
            ? organizationOptions
            : undefined
      }
    }
    // The listener may see the trusted public URL (preserved Host) or its own URL.
    // Headers never nominate an additional trusted origin.
    const trustedFixtureRequestOrigin = (request: Request) =>
      new URL(request.url).origin === authOrigin ? authOrigin : origin
    const exactFixtureTarget = (
      request: Request,
      target: string | undefined,
      path: string
    ) =>
      target === path &&
      request.url === `${trustedFixtureRequestOrigin(request)}${path}`
    const signedInCookieSession = (request: Request) =>
      readNavigationSession(fixtureCookieHeaders(request))
    const renderOrganizationDocument =
      options.renderOrganizationDocument ?? readIndex
    const renderOrganizationPageDocument = async (
      path: string,
      profile?: AccountProfile
    ) => {
      const verification =
        profile && organizationRoutes.read(path)?.page === "organizations"
          ? ` data-email-verified="${profile.emailVerified === true}"`
          : ""
      const html = decorateNavigationDocument(
        (await renderOrganizationDocument(path)).replace(
          '<main id="app"',
          `<main id="app"${verification}${securityEnabled ? ' data-api-key-plugin="true"' : ""}`
        ),
        { profile, multiSessionEnabled, organizationOptions, usernameOptions }
      )
      return options.localizedOrganizationRecipient === true &&
        (path === acceptInvitationHref ||
          organizationRoutes.read(path)?.page === "organizations")
        ? html.replace(
            '<main id="app"',
            `<main id="app" ${localizedOrganizationRecipientAttribute}`
          )
        : html
    }
    const organizationSettings = organizationApi
      ? createFixtureOrganizationSettings({
          routes: organizationRoutes,
          creationPolicy,
          ...(organizationMemberPageSize !== undefined && {
            organizationMemberPageSize
          }),
          ...organizationOptions,
          organizationBillingCode,
          provider: {
            readSession: readNavigationSession,
            list: (headers) => organizationApi.listOrganizations({ headers }),
            create: (headers, body) =>
              organizationApi.createOrganization({ headers, body }),
            activate: (headers, organizationId) =>
              organizationApi.setActiveOrganization({
                headers,
                body: { organizationId }
              })
          },
          renderDocument: renderOrganizationPageDocument
        })
      : undefined
    const organizationSlugCheck =
      organizationApi && hasOrganizationSlugCheck(organizationApi)
        ? createFixtureOrganizationSlugCheck({
            readSession: readNavigationSession,
            policy: creationPolicy ?? resolveOrganizationCreationPolicy({}),
            countMemberships: async (headers) =>
              (await organizationApi.listOrganizations({ headers })).length,
            checkSlug: (headers, slug) =>
              organizationApi.checkOrganizationSlug({ headers, body: { slug } })
          })
        : undefined
    const organizationDynamicRoles = organizationDynamicRoleProvider
      ? createFixtureOrganizationDynamicRoles({
          listOrgRoles: organizationDynamicRoleProvider.listOrgRoles,
          readSession: readNavigationSession
        })
      : undefined
    const organizationTeamCatalogue = organizationTeams?.provider
      ? createFixtureOrganizationTeams({
          provider: organizationTeams.provider,
          maximumTeams,
          readOwnTeams: organizationTeams.readTeams,
          readSession: readNavigationSession
        })
      : undefined
    const organizationTeamRoster = organizationTeams?.roster
      ? createFixtureOrganizationTeamRoster({
          ...organizationTeams.roster,
          readOwnTeams: organizationTeams.readTeams,
          readSession: readNavigationSession
        })
      : undefined
    const organizationUserTeams = organizationTeams
      ? createFixtureOrganizationUserTeams({
          readTeams: organizationTeams.readTeams,
          readSession: readNavigationSession
        })
      : undefined
    const organizationProfile = organizationProfileApi
      ? createFixtureOrganizationProfile({
          organizationLogoFormat: organizationOptions?.logo?.extension ?? "png",
          organizationBillingCode,
          provider: organizationProfileApi,
          readSession: readNavigationSession
        })
      : undefined
    // Keep scoped membership, role and team writes in order.
    const serializeMembershipWrite = createInvitationDecisionQueue()
    const organizationDynamicRoleCreate = organizationDynamicRoleCreation
      ? createFixtureOrganizationDynamicRoleCreate({
          readSession: readNavigationSession,
          hasPermission: organizationDynamicRoleCreation.methods.hasPermission,
          createOrgRole: organizationDynamicRoleCreation.createOrgRole,
          confirmRole: organizationDynamicRoleCreation.confirmRole,
          serialize: serializeMembershipWrite
        })
      : undefined
    const organizationDynamicRoleEdit =
      organizationDynamicRoleEditing && organizationDynamicRoleCreation
        ? createFixtureOrganizationDynamicRoleEdit({
            readSession: readNavigationSession,
            hasPermission:
              organizationDynamicRoleCreation.methods.hasPermission,
            getOrgRole: organizationDynamicRoleEditing.provider.getOrgRole,
            updateOrgRole:
              organizationDynamicRoleEditing.provider.updateOrgRole,
            readRoleName: organizationDynamicRoleEditing.readRoleName,
            confirmRole: organizationDynamicRoleCreation.confirmRole,
            serialize: serializeMembershipWrite
          })
        : undefined
    const organizationDynamicRoleDelete =
      organizationDynamicRoleDeletion &&
      organizationDynamicRoleCreation &&
      organizationDynamicRoleEditing
        ? createFixtureOrganizationDynamicRoleDelete({
            ...organizationDynamicRoleDeletion.checks,
            readSession: readNavigationSession,
            hasPermission:
              organizationDynamicRoleCreation.methods.hasPermission,
            readRoleName: organizationDynamicRoleEditing.readRoleName,
            deleteOrgRole:
              organizationDynamicRoleDeletion.provider.deleteOrgRole,
            serialize: serializeMembershipWrite
          })
        : undefined
    const organizationDynamicRoleDeleteOptions =
      organizationDynamicRoleDeletion &&
      organizationDynamicRoleCreation &&
      organizationDynamicRoleProvider
        ? createFixtureOrganizationDynamicRoleDeleteOptions({
            readSession: readNavigationSession,
            hasPermission:
              organizationDynamicRoleCreation.methods.hasPermission,
            listOrgRoles: organizationDynamicRoleProvider.listOrgRoles,
            readReferencedRoles:
              organizationDynamicRoleDeletion.checks.readReferencedRoles,
            serialize: serializeMembershipWrite
          })
        : undefined
    const organizationTeamCreate = organizationTeams?.confirmTeam
      ? createFixtureOrganizationTeamCreate({
          readSession: readNavigationSession,
          createTeam: organizationTeams.fixture.createTeam,
          confirmTeam: organizationTeams.confirmTeam,
          serialize: serializeMembershipWrite
        })
      : undefined
    const organizationTeamRename =
      organizationTeams?.rename && organizationTeams.confirmTeam
        ? createFixtureOrganizationTeamRename({
            ...organizationTeams.rename,
            readSession: readNavigationSession,
            confirmTeam: organizationTeams.confirmTeam,
            serialize: serializeMembershipWrite
          })
        : undefined
    const organizationTeamMemberAdd =
      organizationTeams?.confirmAssignment && organizationTeams.rename
        ? createFixtureOrganizationTeamMemberAdd({
            readSession: readNavigationSession,
            hasScopedTeam: organizationTeams.rename.hasScopedTeam,
            addTeamMember: organizationTeams.fixture.addTeamMember,
            confirmAssignment: organizationTeams.confirmAssignment,
            serialize: serializeMembershipWrite
          })
        : undefined
    const organizationTeamMemberRemove =
      organizationTeams?.memberRemoval &&
      organizationTeams.rename &&
      organizationTeams.provider
        ? createFixtureOrganizationTeamMemberRemove({
            ...organizationTeams.memberRemoval,
            readSession: readNavigationSession,
            hasScopedTeam: organizationTeams.rename.hasScopedTeam,
            hasPermission: organizationTeams.provider.hasPermission,
            readOwnTeams: organizationTeams.readTeams,
            removeTeamMember: organizationTeams.fixture.removeTeamMember,
            serialize: serializeMembershipWrite
          })
        : undefined
    const organizationTeamMemberCandidates =
      organizationTeams?.readCandidates &&
      organizationTeams.rename &&
      organizationTeams.provider
        ? createFixtureOrganizationTeamMemberCandidates({
            readSession: readNavigationSession,
            hasScopedTeam: organizationTeams.rename.hasScopedTeam,
            hasPermission: organizationTeams.provider.hasPermission,
            readCandidates: organizationTeams.readCandidates,
            serialize: serializeMembershipWrite
          })
        : undefined
    const organizationTeamRemoval =
      organizationTeams?.removal && organizationTeams.rename
        ? createFixtureOrganizationTeamRemoval({
            ...organizationTeams.removal,
            readSession: readNavigationSession,
            hasScopedTeam: organizationTeams.rename.hasScopedTeam,
            serialize: serializeMembershipWrite
          })
        : undefined
    const organizationLifecycle = organizationLifecycleApi
      ? createFixtureOrganizationLifecycle({
          provider: {
            listOrganizations: organizationLifecycleApi.listOrganizations,
            hasPermission: organizationLifecycleApi.hasPermission,
            deleteOrganization: organizationLifecycleApi.deleteOrganization,
            leaveOrganization: (input) =>
              serializeMembershipWrite(input.body.organizationId, () =>
                organizationLifecycleApi.leaveOrganization(input)
              )
          },
          readSession: readNavigationSession,
          disableOrganizationDeletion
        })
      : undefined
    const organizationMemberRemoval = organizationMemberRemovalApi
      ? createFixtureOrganizationMemberRemoval({
          provider: organizationMemberRemovalApi,
          readSession: readNavigationSession,
          serializeMembershipWrite
        })
      : undefined
    const organizationMemberRoleUpdate = organizationMemberRoleUpdateApi
      ? createFixtureOrganizationMemberRoleUpdate({
          provider: organizationMemberRoleUpdateApi,
          readSession: readNavigationSession,
          serializeMembershipWrite,
          allowMultipleRoles: options.organizationAllowMultipleRoles === true
        })
      : undefined
    const organizationPeople = organizationPeopleApi
      ? createFixtureOrganizationPeople({
          provider: organizationPeopleApi,
          readSession: readNavigationSession,
          resendAvailability,
          capacityPolicy,
          exposeOrganizationInvitationRoles:
            options.exposeOrganizationInvitationRoles,
          organizationAllowMultipleRoles: options.organizationAllowMultipleRoles
        })
      : undefined
    const decideInvitation = createInvitationDecisionQueue()
    const organizationResendInvitation =
      renewInvitation && organizationPeopleApi
        ? createFixtureOrganizationResendInvitation({
            renew: renewInvitation,
            provider: organizationPeopleApi,
            readSession: readNavigationSession,
            decideInvitation,
            allowMultipleRoles: options.organizationAllowMultipleRoles === true,
            confirmDelivery: options.confirmInvitationDelivery
          })
        : undefined
    const organizationCancelInvitation = organizationCancelInvitationApi
      ? createFixtureOrganizationCancelInvitation({
          provider: organizationCancelInvitationApi,
          readSession: readNavigationSession,
          decideInvitation
        })
      : undefined
    const organizationRecipientInvitations = organizationRecipientApi
      ? createFixtureOrganizationRecipientInvitations({
          provider: {
            listUserInvitations: organizationRecipientApi.listUserInvitations,
            acceptInvitation: (input) =>
              decideInvitation(input.body.invitationId, () =>
                organizationRecipientApi.acceptInvitation(input)
              ),
            rejectInvitation: (input) =>
              decideInvitation(input.body.invitationId, () =>
                organizationRecipientApi.rejectInvitation(input)
              )
          },
          readSession: readNavigationSession
        })
      : undefined
    const sameFixtureSite = (request: Request, mutation: boolean) => {
      const source = request.headers.get("Origin")
      const site = request.headers.get("Sec-Fetch-Site")
      return (
        (source === authOrigin || (!mutation && source === null)) &&
        site !== "same-site" &&
        site !== "cross-site"
      )
    }
    const fixtureInvitationDocument = async (
      request: Request,
      target: string | undefined
    ) => {
      const invitationId = readInvitationTarget(
        target ?? "",
        acceptInvitationHref
      )
      if (
        organizationRecipientInvitations === undefined ||
        request.method !== "GET" ||
        target === undefined ||
        invitationId === undefined ||
        !exactFixtureTarget(request, target, target) ||
        !sameFixtureSite(request, false)
      ) {
        return invitationPageResponse(404)
      }

      try {
        // Reuse the verified recipient inbox API; rendering never calls a decision endpoint.
        const readInbox = new Request(
          `${authOrigin}${organizationSettingsApiPath}/user-invitations`
        )
        const inbox = await organizationWithoutSessionRefresh.run(true, () =>
          organizationRecipientInvitations(readInbox, {
            exact: true,
            sameSite: true,
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
        if (!inbox.ok) {
          await inbox.body?.cancel()
          if (inbox.status === 401) {
            return new Response(null, {
              status: 303,
              headers: {
                ...privateOrganizationHeaders,
                Location: invitationSignInHref(target)
              }
            })
          }
          return invitationPageResponse(inbox.status === 403 ? 404 : 503)
        }

        const body: unknown = await inbox.json()
        const { invitations } = Schema.decodeUnknownSync(
          ListedRecipientInvitations
        )(body)
        if (!invitations.some(({ id }) => id === invitationId)) {
          return invitationPageResponse(404)
        }

        const document =
          await renderOrganizationPageDocument(acceptInvitationHref)
        const html = document.replace(
          '<main id="app"',
          '<main id="app" data-organization-invitation="true"'
        )
        return invitationPageResponse(200, html)
      } catch {
        return invitationPageResponse(503)
      }
    }
    const challengeError = (status: number) =>
      Response.json(
        { code: status === 503 ? "UNAVAILABLE" : "CHALLENGE_REJECTED" },
        { status, headers: privateRecoveryPageHeaders }
      )
    const verifyFixtureChallenge = async (
      request: Request,
      target: string | undefined,
      path: string
    ) => {
      const isSend = path === `${providerTwoFactorPath}/send-otp`
      const isBackup = path === `${providerTwoFactorPath}/verify-backup-code`
      if (
        !twoFactor?.challengePaths.includes(path) ||
        request.method !== "POST" ||
        target !== path
      ) {
        return challengeError(404)
      }
      if (
        !exactFixtureTarget(request, target, path) ||
        !sameFixtureSite(request, true)
      )
        return challengeError(403)
      try {
        if (await signedInCookieSession(request)) return challengeError(409)
        const context = await auth.$context
        const challenge = context.createAuthCookie("two_factor").name
        const cookie = uniqueCookie(request.headers, challenge)
        if (!cookie) return challengeError(401)
        let kind: "send" | "digits" | "backup" = "digits"
        if (isSend) kind = "send"
        if (isBackup) kind = "backup"
        const verification = await readChallengeVerification(request, kind)
        if (!verification) return challengeError(400)
        const preference = uniqueCookie(
          request.headers,
          context.authCookies.dontRememberToken.name
        )
        // Better Auth also accepts these verification routes for authenticated operations.
        // A second layer of isolation is to forward only the two challenge-specific cookies.
        const response = await auth.handler(
          new Request(`${authOrigin}${path}`, {
            method: "POST",
            body: JSON.stringify(verification),
            signal: request.signal,
            headers: {
              Cookie: preference ? `${cookie}; ${preference}` : cookie,
              Origin: authOrigin,
              "Content-Type": "application/json"
            }
          })
        )
        if (!response.ok) {
          await response.body?.cancel()
          const { status } = response
          return challengeError(
            status === 400 || status === 401 || status === 403 || status === 429
              ? status
              : 503
          )
        }
        const body: unknown = await response.json()
        const cookies = response.headers.getSetCookie()
        if (isSend) {
          if (
            !body ||
            typeof body !== "object" ||
            !("status" in body) ||
            body.status !== true ||
            cookies.length > 0
          )
            return challengeError(503)
          return Response.json(
            { status: true },
            { headers: privateRecoveryPageHeaders }
          )
        }
        const sessionName = context.authCookies.sessionToken.name
        const sessionCookie = cookies
          .find((value) => value.startsWith(`${sessionName}=`))
          ?.split(";", 1)[0]
        if (
          !sessionCookie ||
          !body ||
          typeof body !== "object" ||
          !("user" in body) ||
          !body.user ||
          typeof body.user !== "object" ||
          !("id" in body.user)
        )
          return challengeError(503)
        const live = await readNavigationSession(
          new Headers({ Cookie: sessionCookie })
        )
        if (
          !live ||
          live.user.id !== body.user.id ||
          live.session.userId !== live.user.id
        )
          return challengeError(503)
        const headers = new Headers(privateRecoveryPageHeaders)
        for (const value of cookies) headers.append("Set-Cookie", value)
        // Do not forward the provider's redundant session token or profile in JSON.
        return Response.json({ user: { id: live.user.id } }, { headers })
      } catch {
        return challengeError(503)
      }
    }
    const launcherPages = new Set([
      signInPath,
      publicSignUpPath,
      signOutPath,
      redirectPath,
      verifyEmailPage,
      "/auth/callback",
      "/auth/error",
      "/auth/email-otp",
      "/auth/forgot-password",
      "/auth/reset-password",
      "/auth/reset-link-sent",
      "/auth/magic-link",
      "/auth/magic-link-sent"
    ])
    const launcherDocument = async (path: string) => {
      const html = await (options.renderLauncherDocument ?? readIndex)(path)
      return html.replace(
        '<main id="app"',
        "socialProviders" in auth.options &&
          "github" in auth.options.socialProviders
          ? '<main id="app" data-example-launcher="true" data-github="true"'
          : '<main id="app" data-example-launcher="true"'
      )
    }
    const launcherFeatures = { teamsEnabled: true } as const
    const launcherRoutes = resolveOrganizationRoutes(launcherFeatures)
    const dispatchLauncher = async (request: Request, path: string) => {
      const deletionResponse = await launcherDelete(request, auth.handler)
      if (deletionResponse) return deletionResponse
      if (
        !/^\/api\/auth\/(?:account|security|organization)-settings(?:\/|$)/u.test(
          path
        )
      )
        return auth.handler(request)
      const headers = privateRecoveryPageHeaders
      const session = await signedInCookieSession(request)
      if (!session || session.session.userId !== session.user.id)
        return new Response(null, { status: 404, headers })
      if (!sameFixtureSite(request, request.method === "POST"))
        return new Response(null, { status: 403, headers })
      const security = await launcherSecurity(request, auth.handler, auth.api)
      if (security) return security
      for (const route of [
        launcherAccount,
        launcherTeams,
        launcherOrganizations
      ]) {
        const reply = await route(request, auth.handler)
        if (reply) return reply
      }
      return new Response(null, { status: 404, headers })
    }
    const launcherPrivateDocument = async (request: Request, url: URL) => {
      const headers = privateRecoveryPageHeaders
      const path = url.pathname
      try {
        const session = await signedInCookieSession(request)
        if (!session || session.user.id !== session.session.userId) {
          if (path !== "/") {
            const location = `${signInPath}?redirectTo=${encodeURIComponent(
              path + url.search
            )}`
            return new Response(null, {
              status: 303,
              headers: { ...headers, Location: location }
            })
          }
          return new Response(await launcherDocument(path), {
            headers: { ...headers, "Content-Type": "text/html; charset=utf-8" }
          })
        }
        const html = decorateNavigationDocument(await launcherDocument(path), {
          profile: session.user,
          multiSessionEnabled: true,
          organizationOptions: launcherFeatures
        }).replace(
          '<main id="app"',
          `<main id="app" data-email-verified="${session.user.emailVerified ? "true" : "false"}" data-account-settings="true" data-security-settings="true" data-api-key-plugin="true"`
        )
        const orgPage = launcherRoutes.read(path)
        const needsContext =
          path === launcherRoutes.acceptInvitationHref ||
          (orgPage && orgPage.page !== "organizations")
        const content = needsContext
          ? await launcherContext(request, auth.handler, html)
          : html
        if (content === undefined)
          return new Response(null, { status: 404, headers })
        return new Response(content, {
          headers: { ...headers, "Content-Type": "text/html; charset=utf-8" }
        })
      } catch {
        return new Response(null, { status: 503, headers })
      }
    }
    const challengeDocument = async (
      request: Request,
      target: string | undefined
    ) => {
      const headers = privateRecoveryPageHeaders
      if (
        (fixtureMode && !twoFactor) ||
        request.method !== "GET" ||
        !exactFixtureTarget(request, target, challengeHref) ||
        !sameFixtureSite(request, false)
      ) {
        return new Response(null, { status: 404, headers })
      }
      try {
        if (await signedInCookieSession(request)) {
          return new Response(null, {
            status: 303,
            headers: { ...headers, Location: accountPath }
          })
        }
        const context = await auth.$context
        if (
          !uniqueCookie(
            request.headers,
            context.createAuthCookie("two_factor").name
          )
        ) {
          return new Response(null, {
            status: 303,
            headers: { ...headers, Location: signInPath }
          })
        }
        const document = fixtureMode
          ? await (options.renderTwoFactorDocument ?? readIndex)(challengeHref)
          : (await launcherDocument(challengeHref)).replace(
              '<main id="app"',
              '<main id="app" data-two-factor-email="true"'
            )
        const html = decorateNavigationDocument(document, {
          magicDocument,
          emailDocument,
          usernameOptions,
          twoFactorViewPath,
          organizationOptions
        }).replace(
          '<main id="app"',
          '<main id="app" data-two-factor-challenge="true"'
        )
        return new Response(html, {
          headers: { ...headers, "Content-Type": "text/html; charset=utf-8" }
        })
      } catch {
        return new Response(null, { status: 503, headers })
      }
    }

    const dispatch = async (
      request: globalThis.Request,
      {
        path,
        requestTarget
      }: { readonly path: string; readonly requestTarget: string | undefined }
    ) => {
      if (path === device?.href) {
        const url = new URL(request.url)
        const code = url.searchParams.get("user_code")
        if (
          request.method !== "GET" ||
          !exactFixtureTarget(request, requestTarget, path + url.search) ||
          (url.search &&
            (url.searchParams.size !== 1 ||
              !code ||
              !/^[a-zA-Z0-9-]+$/u.test(code) ||
              code.replaceAll("-", "").length !== device.userCodeLength ||
              code.length > 2 * device.userCodeLength))
        )
          return new Response(null, {
            status: 404,
            headers: privateRecoveryPageHeaders
          })
        return (
          (await assets(path, {
            fixtureMode,
            pluginPage: true,
            renderAuthDocument: options.renderAuthDocument,
            deviceAuthorization: options.deviceAuthorization
          })) ?? new Response(null, { status: 404 })
        )
      }
      if (
        device &&
        [
          "/api/auth/device",
          "/api/auth/device/approve",
          "/api/auth/device/deny",
          "/api/auth/device/code",
          "/api/auth/device/token"
        ].includes(path)
      ) {
        const verify = path === "/api/auth/device"
        const url = new URL(request.url)
        const code = url.searchParams.get("user_code")
        if (
          request.method !== (verify ? "GET" : "POST") ||
          !exactFixtureTarget(
            request,
            requestTarget,
            path + (verify ? url.search : "")
          ) ||
          (verify &&
            (url.searchParams.size !== 1 ||
              !code ||
              code.length !== device.userCodeLength ||
              !/^[A-Z0-9]+$/u.test(code)))
        )
          return new Response(null, { status: 404 })
        const deviceClient = path.endsWith("/code") || path.endsWith("/token")
        if (
          !sameFixtureSite(request, !deviceClient && !verify) ||
          (verify &&
            !request.headers.has("Origin") &&
            request.headers.get("Sec-Fetch-Site") !== "same-origin")
        )
          return new Response(null, { status: 403 })
        if (path.endsWith("/code")) {
          const body: unknown = await request
            .clone()
            .json()
            .catch(() => null)
          if (
            !body ||
            typeof body !== "object" ||
            Object.keys(body).some((key) => key !== "client_id")
          )
            return new Response(null, { status: 400 })
        }
        const response = await auth.handler(request)
        response.headers.set("Cache-Control", "no-store")
        return response
      }
      if (isOrganizationRecipientInvitationsPath(path)) {
        if (!organizationRecipientInvitations) {
          return organizationResponse(404, "NOT_FOUND")
        }
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationRecipientInvitations(request, {
            exact: exactFixtureTarget(request, requestTarget, path),
            sameSite: sameFixtureSite(request, request.method !== "GET"),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationResendInvitationPath(path)) {
        if (!organizationResendInvitation)
          return organizationResponse(404, "NOT_FOUND")
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationResendInvitation(request, {
            exact: exactFixtureTarget(request, requestTarget, path),
            sameSite: sameFixtureSite(request, true),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationCancelInvitationPath(path)) {
        if (!organizationCancelInvitation) {
          return organizationResponse(404, "NOT_FOUND")
        }
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationCancelInvitation(request, {
            exact: exactFixtureTarget(request, requestTarget, path),
            sameSite: sameFixtureSite(request, request.method !== "GET"),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationMemberRemovalPath(path)) {
        if (!organizationMemberRemoval) {
          return organizationResponse(404, "NOT_FOUND")
        }
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationMemberRemoval(request, {
            exact: exactFixtureTarget(request, requestTarget, path),
            sameSite: sameFixtureSite(request, request.method !== "GET"),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationMemberRoleUpdatePath(path)) {
        if (!organizationMemberRoleUpdate) {
          return organizationResponse(404, "NOT_FOUND")
        }
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationMemberRoleUpdate(request, {
            exact: exactFixtureTarget(request, requestTarget, path),
            sameSite: sameFixtureSite(request, request.method !== "GET"),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationDynamicRoleCreatePath(path)) {
        if (!organizationDynamicRoleCreate)
          return organizationResponse(404, "NOT_FOUND")
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationDynamicRoleCreate(request, {
            exact: exactFixtureTarget(
              request,
              requestTarget,
              path + new URL(request.url).search
            ),
            sameSite: sameFixtureSite(request, request.method === "POST"),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationDynamicRoleDeleteOptionsPath(path)) {
        if (!organizationDynamicRoleDeleteOptions)
          return organizationResponse(404, "NOT_FOUND")
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationDynamicRoleDeleteOptions(request, {
            exact: exactFixtureTarget(
              request,
              requestTarget,
              path + new URL(request.url).search
            ),
            sameSite: sameFixtureSite(request, false),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationDynamicRoleDeletePath(path)) {
        if (!organizationDynamicRoleDelete)
          return organizationResponse(404, "NOT_FOUND")
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationDynamicRoleDelete(request, {
            exact: exactFixtureTarget(
              request,
              requestTarget,
              path + new URL(request.url).search
            ),
            sameSite: sameFixtureSite(request, true),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationDynamicRoleEditPath(path)) {
        if (!organizationDynamicRoleEdit)
          return organizationResponse(404, "NOT_FOUND")
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationDynamicRoleEdit(request, {
            exact: exactFixtureTarget(
              request,
              requestTarget,
              path + new URL(request.url).search
            ),
            sameSite: sameFixtureSite(request, request.method === "POST"),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (organizationDynamicRoles && isOrganizationDynamicRolesPath(path)) {
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationDynamicRoles(request, {
            exact: exactFixtureTarget(
              request,
              requestTarget,
              path + new URL(request.url).search
            ),
            sameSite: sameFixtureSite(request, false),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationTeamCreatePath(path)) {
        if (!organizationTeamCreate)
          return organizationResponse(404, "NOT_FOUND")
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationTeamCreate(request, {
            exact: exactFixtureTarget(
              request,
              requestTarget,
              path + new URL(request.url).search
            ),
            sameSite: sameFixtureSite(request, true),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationTeamMemberAddPath(path)) {
        if (!organizationTeamMemberAdd)
          return organizationResponse(404, "NOT_FOUND")
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationTeamMemberAdd(request, {
            exact: exactFixtureTarget(
              request,
              requestTarget,
              path + new URL(request.url).search
            ),
            sameSite: sameFixtureSite(request, true),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationTeamMemberRemovePath(path)) {
        if (!organizationTeamMemberRemove)
          return organizationResponse(404, "NOT_FOUND")
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationTeamMemberRemove(request, {
            exact: exactFixtureTarget(
              request,
              requestTarget,
              path + new URL(request.url).search
            ),
            sameSite: sameFixtureSite(request, true),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationTeamMemberCandidatesPath(path)) {
        if (!organizationTeamMemberCandidates)
          return organizationResponse(404, "NOT_FOUND")
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationTeamMemberCandidates(request, {
            exact: exactFixtureTarget(
              request,
              requestTarget,
              path + new URL(request.url).search
            ),
            sameSite: sameFixtureSite(request, false),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationTeamRemovalPath(path)) {
        if (!organizationTeamRemoval)
          return organizationResponse(404, "NOT_FOUND")
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationTeamRemoval(request, {
            exact: exactFixtureTarget(
              request,
              requestTarget,
              path + new URL(request.url).search
            ),
            sameSite: sameFixtureSite(request, true),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationTeamRenamePath(path)) {
        if (!organizationTeamRename)
          return organizationResponse(404, "NOT_FOUND")
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationTeamRename(request, {
            exact: exactFixtureTarget(
              request,
              requestTarget,
              path + new URL(request.url).search
            ),
            sameSite: sameFixtureSite(request, true),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationTeamRosterPath(path)) {
        if (!organizationTeamRoster)
          return organizationResponse(404, "NOT_FOUND")
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationTeamRoster(request, {
            exact: exactFixtureTarget(
              request,
              requestTarget,
              path + new URL(request.url).search
            ),
            sameSite: sameFixtureSite(request, false),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationTeamsPath(path)) {
        if (!organizationTeamCatalogue)
          return organizationResponse(404, "NOT_FOUND")
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationTeamCatalogue(request, {
            exact: exactFixtureTarget(
              request,
              requestTarget,
              path + new URL(request.url).search
            ),
            sameSite: sameFixtureSite(request, false),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationUserTeamsPath(path)) {
        if (!organizationUserTeams)
          return organizationResponse(404, "NOT_FOUND")
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationUserTeams(request, {
            exact: exactFixtureTarget(
              request,
              requestTarget,
              path + new URL(request.url).search
            ),
            sameSite: sameFixtureSite(request, false),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationPeopleApiPath(path)) {
        if (!organizationPeople) {
          return organizationResponse(404, "NOT_FOUND")
        }
        const target =
          request.method === "GET" ? path + new URL(request.url).search : path
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationPeople(request, {
            exact: exactFixtureTarget(request, requestTarget, target),
            sameSite: sameFixtureSite(request, request.method !== "GET"),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationLifecycleApiPath(path)) {
        if (!organizationLifecycle) {
          return organizationResponse(404, "NOT_FOUND")
        }
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationLifecycle(request, {
            exact: exactFixtureTarget(request, requestTarget, path),
            sameSite: sameFixtureSite(request, request.method === "POST"),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationProfileApiPath(path)) {
        return (
          organizationProfile?.(request, {
            exact: exactFixtureTarget(request, requestTarget, path),
            sameSite: sameFixtureSite(request, request.method !== "GET"),
            sessionHeaders: fixtureCookieHeaders(request)
          }) ?? unavailableOrganizationRoute()
        )
      }
      if (path === organizationSlugCheckPath) {
        if (!organizationSlugCheck) return unavailableOrganizationRoute()
        return organizationWithoutSessionRefresh.run(true, () =>
          organizationSlugCheck(request, {
            exact: exactFixtureTarget(
              request,
              requestTarget,
              organizationSlugCheckPath
            ),
            sameSite: sameFixtureSite(request, true),
            sessionHeaders: fixtureCookieHeaders(request)
          })
        )
      }
      if (isOrganizationApiPath(path)) {
        return (
          organizationSettings?.api(request, {
            exact: exactFixtureTarget(
              request,
              requestTarget,
              organizationSettingsApiPath
            ),
            sameSite: sameFixtureSite(request, request.method !== "GET"),
            sessionHeaders: fixtureCookieHeaders(request)
          }) ?? unavailableOrganizationRoute()
        )
      }
      if (
        path === "/api/auth/organization" ||
        path.startsWith("/api/auth/organization/")
      ) {
        return unavailableOrganizationRoute()
      }
      if (
        path === acceptInvitationHref ||
        path.startsWith(`${acceptInvitationHref}/`)
      ) {
        return fixtureInvitationDocument(request, requestTarget)
      }
      if (organizationRoutes.ownsPath(path)) {
        const route = organizationRoutes.read(path)
        const page = () =>
          organizationSettings?.page(path, {
            route,
            admitted:
              request.method === "GET" &&
              exactFixtureTarget(
                request,
                requestTarget,
                path + new URL(request.url).search
              ) &&
              sameFixtureSite(request, false),
            sessionHeaders: fixtureCookieHeaders(request)
          }) ?? unavailableOrganizationRoute()
        return route?.page === "people" ||
          route?.page === "roles" ||
          route?.page === "teams"
          ? organizationWithoutSessionRefresh.run(true, page)
          : page()
      }
      if (path === challengeHref || path === `${challengeHref}/`) {
        return challengeDocument(request, requestTarget)
      }
      if (
        path === providerTwoFactorPath ||
        path.startsWith(`${providerTwoFactorPath}/`)
      ) {
        return verifyFixtureChallenge(request, requestTarget, path)
      }
      if (path === deleteAccountPath) {
        if (
          !deletion ||
          !exactFixtureTarget(request, requestTarget, deleteAccountPath)
        ) {
          return new Response(null, {
            status: 404,
            headers: privateRecoveryPageHeaders
          })
        }
        const canonical =
          request.url === `${authOrigin}${deleteAccountPath}`
            ? request
            : new Request(`${authOrigin}${deleteAccountPath}`, request)
        return deletion.handle(canonical, { target: requestTarget, auth })
      }
      if (
        twoFactor &&
        (path === fixtureTwoFactorPath ||
          path.startsWith(`${fixtureTwoFactorPath}/`))
      ) {
        return twoFactor.handle(request, {
          target: requestTarget,
          requestOrigin: trustedFixtureRequestOrigin(request),
          auth
        })
      }
      if (
        securityEnabled &&
        isFixturePasskeyOrigin(authOrigin) &&
        path.startsWith(`${fixturePasskeysPath}/`)
      ) {
        return handleFixturePasskeys(request, {
          requestOrigin: origin,
          authOrigin,
          target: requestTarget,
          dispatch: (input) => auth.handler(input)
        })
      }
      if (
        securityEnabled &&
        organizationApi &&
        path.startsWith(`${organizationKeyPath}/`)
      ) {
        if (
          !hasPersonalApiKeyMethods(auth.api) ||
          !hasOrganizationKeyMethods(auth.api)
        )
          return organizationResponse(503, "UNAVAILABLE")
        const scope = organizationKeyScope(path, auth.api)
        if (!scope) return organizationResponse(404, "NOT_FOUND")
        return handleFixturePersonalApiKeys(request, {
          organization: scope,
          requestOrigin: trustedFixtureRequestOrigin(request),
          authOrigin,
          target: requestTarget,
          auth: auth.api,
          readSession: readNavigationSession
        })
      }
      if (
        securityEnabled &&
        (path === personalApiKeysPath ||
          path.startsWith(`${personalApiKeysPath}/`))
      ) {
        if (!hasPersonalApiKeyMethods(auth.api))
          return new Response(null, {
            status: 503,
            headers: { "Cache-Control": "no-store" }
          })
        return handleFixturePersonalApiKeys(request, {
          requestOrigin: trustedFixtureRequestOrigin(request),
          authOrigin,
          target: requestTarget,
          auth: auth.api,
          readSession: readNavigationSession
        })
      }
      if (
        securityEnabled &&
        (path === securitySettingsPath ||
          path.startsWith(`${securitySettingsPath}/`))
      ) {
        const run = () =>
          handleFixtureSecuritySettings(request, {
            requestOrigin: trustedFixtureRequestOrigin(request),
            authOrigin,
            target: requestTarget,
            auth: auth.api,
            requestRecovery,
            firstPassword: firstPasswordPolicy && {
              issue: (owner, send) => firstPasswordPolicy.issue(owner, send),
              complete: (owner, otp, password, signal) =>
                firstPasswordPolicy.complete(owner, async () => {
                  const input = new Request(
                    new URL("/api/auth/email-otp/reset-password", authOrigin),
                    {
                      method: "POST",
                      headers: {
                        Origin: authOrigin,
                        "Content-Type": "application/json"
                      },
                      body: JSON.stringify({
                        email: owner.email,
                        otp,
                        password
                      }),
                      signal
                    }
                  )
                  const response = await handleFixtureRecovery(input, {
                    origin: authOrigin,
                    url: new URL(input.url),
                    authCookiePrefix,
                    dispatch: (message) => auth.handler(message)
                  })
                  return response.ok
                })
            },
            readSession: readNavigationSession
          })
        return link ? link.serialize(run) : run()
      }

      if (
        accountSettings &&
        (path === accountSettingsPath ||
          path.startsWith(`${accountSettingsPath}/`))
      ) {
        const run = () =>
          handleFixtureAccountSettings(request, {
            verifyCurrentEmail: accountSettings.verifyCurrentEmail,
            otpLength: emailDocument?.otpLength,
            requestOrigin: origin,
            authOrigin,
            target: requestTarget,
            provider: {
              readSession: readNavigationSession,
              dispatch: (input) =>
                accountSettings.dispatch(input, (message) =>
                  auth.handler(message)
                )
            }
          })
        return link ? link.serialize(run) : run()
      }

      if (fixtureMode && request.method === "POST") {
        if (
          (accountSettings?.verifyCurrentEmail &&
            path === `/api/auth${sendVerificationPath}`) ||
          (emailOtpEntry &&
            [emailOtpLoginPath, sendVerificationPath, verifyEmailPath].some(
              (route) => path === `/api/auth${route}`
            ))
        ) {
          if (
            !sameFixtureSite(request, true) ||
            !exactFixtureTarget(request, requestTarget, path)
          )
            return new Response(null, { status: 403 })
          if (path === `/api/auth${emailOtpLoginPath}`) {
            if (!emailDocument?.signIn)
              return new Response(null, { status: 404 })
            const response = await auth.handler(request)
            response.headers.set("Cache-Control", "no-store")
            return response
          }
        }
        if (path === `/api/auth${sendVerificationPath}`) {
          return fixtureVerificationResponse(
            () => auth.handler(request),
            "success"
          )
        }
        if (path === `/api/auth${verifyEmailPath}`) {
          return fixtureVerificationResponse(
            () => auth.handler(request),
            "status"
          )
        }
      }

      if (isFixturePhonePath(path, phoneNumberOptions)) {
        if (
          !phoneNumberOptions ||
          request.method !== "POST" ||
          !exactFixtureTarget(request, requestTarget, path)
        )
          return new Response(null, { status: 404 })
        if (!sameFixtureSite(request, true))
          return new Response(null, { status: 403 })
        // Only the SDK's exact removal payload may reach the generic provider endpoint.
        if (
          path === "/api/auth/update-user" &&
          (!request.headers
            .get("content-type")
            ?.startsWith("application/json") ||
            !isPhoneRemoval(
              await request
                .clone()
                .json()
                .catch(() => null)
            ))
        )
          return new Response(null, { status: 400 })
        const verification =
          path === "/api/auth/phone-number/verify" &&
          !phoneNumberOptions.signUpOnVerification
            ? request.clone()
            : undefined
        const response = await auth.handler(request)
        if (verification && response.status === 500) {
          const failure: unknown = await response
            .clone()
            .json()
            .catch(() => null)
          const body: unknown = await verification.json().catch(() => null)
          if (
            failure &&
            typeof failure === "object" &&
            "code" in failure &&
            failure.code === "FAILED_TO_UPDATE_USER" &&
            body &&
            typeof body === "object" &&
            "phoneNumber" in body &&
            typeof body.phoneNumber === "string" &&
            !("updatePhoneNumber" in body)
          ) {
            const { adapter } = await auth.$context
            const user = await adapter.findOne({
              model: "user",
              where: [{ field: "phoneNumber", value: body.phoneNumber }]
            })
            if (!user)
              return Response.json(
                { code: "PHONE_NUMBER_NOT_EXIST" },
                {
                  status: 400,
                  headers: { "Cache-Control": "no-store" }
                }
              )
          }
        }
        response.headers.set("Cache-Control", "no-store")
        return response
      }

      if (
        path === "/api/auth/sign-in/magic-link" ||
        path === "/api/auth/magic-link/verify"
      ) {
        const sending = path === "/api/auth/sign-in/magic-link"
        const target = sending ? path : path + new URL(request.url).search
        if (
          !magicLinkOptions ||
          request.method !== (sending ? "POST" : "GET") ||
          !exactFixtureTarget(request, requestTarget, target)
        )
          return new Response(null, { status: 404 })
        if (!sameFixtureSite(request, sending))
          return new Response(null, { status: 403 })
        // A direct loopback listener has no trusted forwarding proxy.
        request.headers.set("x-forwarded-for", hostname)
        const response = await auth.handler(request)
        response.headers.set("Cache-Control", "no-store")
        response.headers.set("Referrer-Policy", "no-referrer")
        return response
      }

      if (path === "/api/auth/sign-in/anonymous") {
        if (
          !fixtureMode ||
          !anonymousOptions ||
          request.method !== "POST" ||
          !exactFixtureTarget(request, requestTarget, path)
        )
          return new Response(null, { status: 404 })
        if (!sameFixtureSite(request, true))
          return new Response(null, { status: 403 })
        const response = await auth.handler(request)
        response.headers.set("Cache-Control", "no-store")
        return response
      }

      if (path === usernameAvailabilityPath) {
        if (
          !fixtureMode ||
          !usernameOptions ||
          usernameOptions.isUsernameAvailable !== true ||
          request.method !== "POST" ||
          !exactFixtureTarget(request, requestTarget, path)
        )
          return new Response(null, { status: 404 })
        if (!sameFixtureSite(request, true))
          return new Response(null, { status: 403 })
        const response = await auth.handler(request)
        response.headers.set("Cache-Control", "no-store")
        return response
      }

      if (
        fixtureMode &&
        request.method === "POST" &&
        path === `/api/auth${signUpPath}`
      ) {
        const response = await auth.handler(request)
        response.headers.set("Cache-Control", "no-store")
        return response
      }

      if (
        fixtureMode &&
        request.method === "POST" &&
        path === "/api/auth/sign-in/username"
      ) {
        // This plugin route does not reject every foreign first-login POST.
        if (request.headers.get("Origin") !== authOrigin) {
          return new Response(null, { status: 403 })
        }

        return auth.handler(request)
      }

      if (
        (request.method === "POST" &&
          (path === "/api/auth/sign-in/email" ||
            (fixtureMode && path === signOutAuthPath))) ||
        (request.method === "GET" && path === sessionPath)
      ) {
        return auth.handler(request)
      }

      if (request.method !== "GET") {
        return new Response(null, { status: 404 })
      }

      if (fixtureMode && path === "/admin/users") {
        const headers = { "Cache-Control": "no-store" }
        try {
          const session = await readNavigationSession(request.headers)
          if (!session || session.session.userId !== session.user.id) {
            return new Response(null, {
              status: 303,
              headers: {
                ...headers,
                Location: `${signInPath}?returnTo=%2Fadmin%2Fusers`
              }
            })
          }
          const html = await (options.renderAdminUsersDocument ?? readIndex)()
          return new Response(
            html.replace(
              '<main id="app"',
              '<main id="app" data-admin-users="true"'
            ),
            {
              headers: {
                ...headers,
                "Content-Type": "text/html; charset=utf-8"
              }
            }
          )
        } catch {
          return new Response(null, { status: 503, headers })
        }
      }

      if (path === securityPagePath) {
        const headers = { "Cache-Control": "no-store" }
        if (!securityEnabled) {
          return new Response(null, { status: 404, headers })
        }
        try {
          const session = await readNavigationSession(request.headers)
          if (!session || session.session.userId !== session.user.id) {
            return new Response(null, {
              status: 303,
              headers: { ...headers, Location: signInPath }
            })
          }
          const document = await (options.renderSecurityDocument ?? readIndex)()
          const index =
            isFixturePasskeyOrigin(authOrigin) &&
            !document.includes(`name="${fixtureContinuationMeta.name}"`)
              ? addFixtureContinuationMarker(document)
              : document
          const html = decorateNavigationDocument(index, {
            magicDocument,
            emailDocument,
            multiSessionEnabled,
            profile: session.user,
            usernameOptions,
            organizationOptions
          }).replace(
            '<main id="app"',
            deletion?.deleteUser.sendDeleteAccountVerification
              ? '<main id="app" data-security-settings="true" data-delete-verification="true"'
              : '<main id="app" data-security-settings="true"'
          )
          return new Response(html, {
            headers: { ...headers, "Content-Type": "text/html; charset=utf-8" }
          })
        } catch {
          return new Response(null, { status: 503, headers })
        }
      }

      if (path === accountPath) {
        const session = await auth.api.getSession({ headers: request.headers })
        const headers = { "Cache-Control": "no-store" }
        if (!session || session.session.userId !== session.user.id) {
          return new Response(null, {
            status: 303,
            headers: { ...headers, Location: signInPath }
          })
        }
        if (
          fixtureMode &&
          (options.renderAccountDocument || (accountSettings && emailDocument))
        ) {
          const index = await (options.renderAccountDocument ?? readIndex)()
          const html = decorateNavigationDocument(index, {
            magicDocument,
            emailDocument,
            phoneDocument,
            multiSessionEnabled,
            profile: session.user,
            usernameOptions,
            organizationOptions
          }).replace(
            '<main id="app"',
            '<main id="app" data-account-settings="true"'
          )
          return new Response(html, {
            headers: { ...headers, "Content-Type": "text/html; charset=utf-8" }
          })
        }

        const signOutLink = fixtureMode
          ? `<a href="${signOutPath}">Sign Out</a>`
          : ""
        const verificationLink =
          fixtureMode && !session.user.emailVerified
            ? '<a href="/auth/verify-email">Verify email</a>'
            : ""
        const directLink =
          link && !session.user.emailVerified
            ? `<a href="${verifyEmailLinkPath}">Verify email by link</a>`
            : ""
        const links = `${signOutLink}${verificationLink}${directLink}`
        const plain = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Account</title><h1>Account</h1>${links}</html>`
        let html = plain
        if (fixtureMode && options.publicOrigin === undefined) {
          const profile = encodeProfile(session.user)
          const index = await readIndex()
          const account = index.replace(
            /<main id="app"[^>]*><\/main>/u,
            () => `<main id="app" class="mx-auto grid w-full max-w-xl gap-6 px-4 py-8" data-account-profile="${profile}">
              <h1 class="font-heading text-2xl font-semibold">Account</h1>
              <section id="account-user" class="rounded-xl bg-card p-4 ring-1 ring-foreground/10"></section>
              <div class="flex flex-wrap gap-4 text-sm underline">${links}</div>
            </main>`
          )
          if (account !== index)
            html = markUsernamePlugin(
              markEmailOtpDocument(
                markMultiSessionPlugin(account, multiSessionEnabled),
                emailDocument
              ),
              usernameOptions
            )
        }
        return new Response(html, {
          headers: { ...headers, "Content-Type": "text/html; charset=utf-8" }
        })
      }
      if (
        magicDocument?.emailAndPasswordEnabled === false &&
        passwordOnlyViews.has(path)
      ) {
        // Both the public router and the explicit document host land on sign-in,
        // where the existing Phone / Email OTP / Magic Link precedence applies.
        if (
          !exactFixtureTarget(request, requestTarget, path) &&
          !exactFixtureTarget(request, requestTarget, `${path}?view=document`)
        )
          return new Response(null, { status: 404 })
        return new Response(null, {
          status: 303,
          headers: { Location: signInPath, "Cache-Control": "no-store" }
        })
      }
      const projectsHomeProfile = path === "/" && projectsHome
      const publicPage =
        allowPublicNavigation &&
        requestTarget === path &&
        isPublicNavigationPath(path)
      if (projectsHomeProfile || publicPage) {
        const state = await readNavigationDocument(request.headers, {
          home: projectsHomeProfile,
          publicPage
        })
        const page = await assets(path, {
          requiredSignupDepartment,
          fixtureMode,
          renderAuthDocument: options.renderAuthDocument,
          twoFactorViewPath,
          ...state
        })
        return page ?? new Response(null, { status: 404 })
      }
      return (
        (await assets(path, {
          requiredSignupDepartment,
          fixtureMode,
          renderAuthDocument: options.renderAuthDocument,
          twoFactorViewPath,
          deviceAuthorization: options.deviceAuthorization,
          phoneDocument,
          magicDocument,
          emailDocument,
          pluginPage:
            (magicHrefs.includes(path) ||
              phoneHrefs.includes(path) ||
              (emailDocument?.signIn && path === emailHref) ||
              (!!emailDocument?.passwordReset &&
                (path === "/auth/forgot-password" ||
                  path === "/auth/reset-password"))) &&
            exactFixtureTarget(request, requestTarget, path),
          anonymousOptions,
          usernameOptions
        })) ?? new Response(null, { status: 404 })
      )
    }
    handle = (request, requestTarget) => {
      const url = new globalThis.URL(request.url)
      const path = url.pathname
      if (
        !fixtureMode &&
        (path === "/" ||
          path === accountPath ||
          path === securityPagePath ||
          (path === launcherRoutes.acceptInvitationHref &&
            readInvitationTarget(
              path + url.search,
              launcherRoutes.acceptInvitationHref
            ) !== undefined) ||
          launcherRoutes.read(path))
      ) {
        if (
          request.method !== "GET" ||
          !exactFixtureTarget(request, requestTarget, path + url.search)
        ) {
          return Promise.resolve(new Response(null, { status: 404 }))
        }
        return launcherPrivateDocument(request, url)
      }
      if (!fixtureMode && launcherPages.has(path)) {
        if (
          request.method !== "GET" ||
          !exactFixtureTarget(request, requestTarget, path + url.search)
        ) {
          return Promise.resolve(new Response(null, { status: 404 }))
        }
        return launcherDocument(path).then(
          (html) =>
            new Response(html, {
              headers: {
                ...privateRecoveryPageHeaders,
                "Content-Type": "text/html; charset=utf-8"
              }
            })
        )
      }
      if (!fixtureMode && path.startsWith("/api/auth/")) {
        // Never fall through to the SQLite fixture handlers.
        if (
          (request.method !== "GET" && request.method !== "POST") ||
          !exactFixtureTarget(request, requestTarget, path + url.search)
        ) {
          return Promise.resolve(new Response(null, { status: 404 }))
        }
        return dispatchLauncher(request, path)
      }
      if (
        configuredOrganization &&
        path === signInPath &&
        readInvitationSignInReturn(url, acceptInvitationHref) !== undefined
      ) {
        if (
          request.method !== "GET" ||
          !exactFixtureTarget(request, requestTarget, path + url.search) ||
          !sameFixtureSite(request, false)
        ) {
          return Promise.resolve(invitationPageResponse(404))
        }
        return renderOrganizationDocument(signInPath).then(
          (document) =>
            invitationPageResponse(
              200,
              decorateNavigationDocument(
                addFixtureContinuationMarker(document),
                {
                  organizationOptions,
                  phoneDocument,
                  twoFactorViewPath,
                  anonymousOptions,
                  usernameOptions
                }
              )
            ),
          () => invitationPageResponse(503)
        )
      }
      if (
        recoveryLink &&
        request.method === "POST" &&
        path === linkRecoveryRequestPath
      ) {
        return handleRecoveryLinkRequest(request, {
          requestTarget,
          origin,
          authCookiePrefix,
          dispatch: (input) => recoveryLink.dispatch(() => auth.handler(input))
        })
      }
      if (
        recoveryCompletion &&
        request.method === "POST" &&
        path === linkRecoveryConfirmationPath
      ) {
        return handleRecoveryLinkConfirmation(request, {
          requestTarget,
          origin,
          authCookiePrefix,
          dispatch: (input) => {
            const runConfirmation = () =>
              dispatchFixtureRecovery(() =>
                recoveryCompletion.runScoped(() => auth.handler(input))
              )
            return link ? link.serialize(runConfirmation) : runConfirmation()
          }
        })
      }
      if (otpRecoveryEnabled && isRecoveryPath(path)) {
        return handleFixtureRecovery(request, {
          url,
          origin,
          authCookiePrefix,
          dispatch: (input) => {
            const runRecovery = () => auth.handler(input)
            return link ? link.serialize(runRecovery) : runRecovery()
          }
        })
      }
      if (
        path === passwordRecoveryOtpPath ||
        (otpRecoveryEnabled && path === signInPath && request.method === "GET")
      ) {
        const originHeader = request.headers.get("Origin")
        const recoveryAdmitted =
          otpRecoveryEnabled &&
          request.method === "GET" &&
          url.origin === origin &&
          isCleanPage(url, path) &&
          // The adapter's URL can normalize the original request target.
          requestTarget === path &&
          (originHeader === null || originHeader === origin) &&
          request.headers.get("Sec-Fetch-Site") !== "cross-site" &&
          isSignedOutRecoveryRequest(request.headers, authCookiePrefix)
        if (
          request.method === "GET" &&
          (recoveryAdmitted || path === signInPath)
        ) {
          return assets(path, {
            fixtureMode,
            recoveryAdmitted,
            magicDocument,
            emailDocument,
            renderAuthDocument: options.renderAuthDocument
          }).then((response) => response ?? new Response(null, { status: 404 }))
        }
        return Promise.resolve(
          new Response(null, {
            status: 404,
            headers: privateRecoveryPageHeaders
          })
        )
      }
      if (path === verifyEmailLinkPath) {
        if (
          link &&
          request.method === "GET" &&
          url.origin === origin &&
          !url.search
        ) {
          return link.serialize(() => verificationPage(request))
        }
        return Promise.resolve(
          new Response(null, {
            status: 404,
            headers: privateRecoveryPageHeaders
          })
        )
      }
      if (link?.matches(path)) {
        return link.handle(request, {
          url,
          provider: {
            send: (headers, email) =>
              auth.api.sendVerificationEmail({
                headers,
                body: { email },
                asResponse: true
              }),
            verify: (headers, token) =>
              auth.api.verifyEmail({
                headers,
                query: { token },
                asResponse: true
              })
          }
        })
      }

      const run = () => dispatch(request, { path, requestTarget })
      // Order OTP, sign-out and session reads that can refresh/delete a session
      // against link operations, without changing their existing handlers.
      if (
        link &&
        ((request.method === "POST" &&
          (path === signOutAuthPath ||
            path === `/api/auth${verifyEmailPath}`)) ||
          (request.method === "GET" &&
            (path === sessionPath || path === accountPath)))
      ) {
        return link.serialize(run)
      }
      return run()
    }

    // Better Auth's OTP reset addresses a user by email. In this disposable mode,
    // keep the fresh-owner check and credential write ordered against all mutations,
    // including email reassignment, session revocation and other credential writes.
    if (firstPasswordPolicy) {
      const dispatchRequest = handle
      const serialize = createInvitationDecisionQueue()
      handle = (request, target) =>
        serialize("first-password", () => dispatchRequest(request, target))
    }
    return {
      origin,
      ...(readSignupDepartment && { readSignupDepartment }),
      confirmDeleteVerification:
        deletion && options.receiveDeleteVerification
          ? (cookie: string, verificationLink: string) =>
              deletion.confirmVerification(
                new Request(`${authOrigin}${deleteAccountPath}`, {
                  method: "POST",
                  headers: {
                    Cookie: cookie,
                    Origin: authOrigin,
                    "Content-Type": "application/json"
                  },
                  body: "{}"
                }),
                { target: deleteAccountPath, auth },
                verificationLink
              )
          : undefined,
      organizationTeamFixture: organizationTeams?.fixture,
      organizationDynamicRoleFixture: organizationDynamicRoleCreation &&
        organizationDynamicRoleDeletion && {
          createOrgRole: organizationDynamicRoleCreation.createOrgRole,
          updateMemberRole:
            organizationDynamicRoleCreation.methods.updateMemberRole,
          seedInvitation:
            organizationDynamicRoleDeletion.provider.createInvitation
        },
      magicDocument,
      organizationRouteRoots: organizationRoutes.routeRoots,
      acceptInvitationHref: configuredOrganization
        ? acceptInvitationHref
        : undefined,
      fixtureNavigationDocument: (path: string, headers: Headers) =>
        allowPublicNavigation && isPublicNavigationPath(path)
          ? readNavigationDocument(headers, {
              home: path === "/",
              publicPage: true
            })
          : undefined,
      close: async () => {
        try {
          await closeServer()
        } finally {
          close()
        }
      }
    }
  } catch (cause) {
    await closeServer()
    throw cause
  }
}
