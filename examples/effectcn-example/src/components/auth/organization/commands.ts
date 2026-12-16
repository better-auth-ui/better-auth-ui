import { Data, Effect, Layer, Match, Random, Result, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"

import {
  BillingCodeField,
  defaultOrganizationSlugPrefix,
  resolveOrganizationRoutes,
  type OrganizationPage
} from "../../../organization-route-config"

import { slugCheckLayer, type SlugChecker } from "./organization-slug-check"

export { defaultOrganizationSlugPrefix, type OrganizationPage }

export function organizationPageHref(
  slug: string,
  {
    page,
    slugPrefix = defaultOrganizationSlugPrefix
  }: {
    readonly page: OrganizationPage
    readonly slugPrefix?: string
  }
) {
  return resolveOrganizationRoutes({ slugPrefix }).href(slug, page)
}

export const OrganizationSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  slug: Schema.String,
  logo: Schema.optionalKey(Schema.String)
})
export type Organization = typeof OrganizationSchema.Type

export const CreationDenialCodeSchema = Schema.Literals([
  "ORGANIZATION_CREATION_DISABLED",
  "ORGANIZATION_LIMIT_REACHED"
])
export type CreationDenialCode = typeof CreationDenialCodeSchema.Type
export const CreationEligibilitySchema = Schema.Union([
  Schema.Struct({ allowed: Schema.Literal(true) }),
  Schema.Struct({
    allowed: Schema.Literal(false),
    code: CreationDenialCodeSchema
  })
])
export type CreationEligibility = typeof CreationEligibilitySchema.Type

export const OrganizationSnapshotSchema = Schema.Struct({
  organizations: Schema.Array(OrganizationSchema),
  activeOrganizationId: Schema.NullOr(Schema.String),
  creationEligibility: Schema.optionalKey(CreationEligibilitySchema)
})
export type OrganizationSnapshot = typeof OrganizationSnapshotSchema.Type

export const organizationBillingCodeValueField = {
  billingCode: Schema.optionalKey(Schema.NullOr(Schema.String))
}

const OrganizationModelFields = Schema.Struct({
  organization: Schema.Array(BillingCodeField)
})
export const organizationModelFieldsField = {
  modelFields: Schema.optionalKey(OrganizationModelFields)
}

export const organizationBillingCodeField = (options?: {
  readonly modelFields?: typeof OrganizationModelFields.Type
}) => options?.modelFields?.organization[0]

const createArgs = {
  name: Schema.String,
  slug: Schema.optionalKey(Schema.String),
  ...organizationBillingCodeValueField
}
const switchArgs = { organizationId: Schema.String }
const CreateInput = Schema.Struct({ ...createArgs, slug: Schema.String })
const SwitchInput = Schema.Struct(switchArgs)
export type CreateOrganizationInput = typeof CreateInput.Type
export type SwitchOrganizationInput = typeof SwitchInput.Type

export class OrganizationUnavailable extends Data.TaggedError("Unavailable") {}
export class OrganizationSignedOut extends Data.TaggedError("SignedOut") {}
export class OrganizationInvalidInput extends Data.TaggedError(
  "InvalidInput"
) {}
export class OrganizationSlugTaken extends Data.TaggedError("SlugTaken") {}

export class OrganizationCreationDisabled extends Data.TaggedError(
  "CreationDisabled"
) {}
export class OrganizationCreationLimitReached extends Data.TaggedError(
  "CreationLimitReached"
) {}

export type OrganizationFailure =
  | OrganizationUnavailable
  | OrganizationSignedOut
  | OrganizationInvalidInput
  | OrganizationSlugTaken
  | OrganizationCreationDisabled
  | OrganizationCreationLimitReached

export type OrganizationCommands = {
  readonly checkSlug?: SlugChecker
  readonly read: () => Effect.Effect<OrganizationSnapshot, OrganizationFailure>
  readonly create: (
    input: CreateOrganizationInput
  ) => Effect.Effect<OrganizationSnapshot, OrganizationFailure>
  readonly switchActive: (
    input: SwitchOrganizationInput
  ) => Effect.Effect<OrganizationSnapshot, OrganizationFailure>
}

export const SnapshotResult = UiSchema.TaggedEnum({
  Loaded: { snapshot: OrganizationSnapshotSchema },
  Unavailable: {},
  SignedOut: {},
  InvalidInput: {},
  SlugTaken: {},
  CreationDisabled: {},
  CreationLimitReached: {}
})

const settle = (
  effect: Effect.Effect<OrganizationSnapshot, OrganizationFailure>
) =>
  Effect.match(effect, {
    onSuccess: (snapshot) => SnapshotResult.Loaded({ snapshot }),
    onFailure: Match.type<OrganizationFailure>().pipe(
      Match.tagsExhaustive({
        Unavailable: () => SnapshotResult.Unavailable(),
        SignedOut: () => SnapshotResult.SignedOut(),
        InvalidInput: () => SnapshotResult.InvalidInput(),
        SlugTaken: () => SnapshotResult.SlugTaken(),
        CreationDisabled: () => SnapshotResult.CreationDisabled(),
        CreationLimitReached: () => SnapshotResult.CreationLimitReached()
      })
    )
  })

export const maxOrganizationSlugLength = 64
const maxGeneratedSlugRetries = 4

const generatedSlugBase = (name: string) =>
  name
    .normalize("NFKD")
    .replaceAll(/\p{Mark}/gu, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .replaceAll(/^-+|-+$/gu, "")

const trimSlugBase = (base: string, limit: number) =>
  base.slice(0, limit).replace(/-$/u, "")

const isSlugTaken = Schema.is(Schema.TaggedStruct("SlugTaken", {}))

const createWithGeneratedSlug = (
  input: Omit<CreateOrganizationInput, "slug">,
  create: OrganizationCommands["create"]
) =>
  Effect.gen(function* () {
    const base = generatedSlugBase(input.name)
    for (let attempt = 0; ; attempt++) {
      let slug = trimSlugBase(base, maxOrganizationSlugLength)
      if (!slug || attempt > 0) {
        const nonce = yield* Random.nextIntBetween(0, 2 ** 32)
        const suffix = `${attempt}${nonce.toString(36)}`
        const prefix = trimSlugBase(
          base || "organization",
          maxOrganizationSlugLength - suffix.length - 1
        )
        slug = `${prefix}-${suffix}`
      }

      const result = yield* Effect.result(create({ ...input, slug }))
      if (Result.isSuccess(result)) return result.success
      if (!isSlugTaken(result.failure) || attempt === maxGeneratedSlugRetries)
        return yield* Effect.fail(result.failure)
    }
  })

export class ReadOrganizations extends Command.Service<ReadOrganizations>()(
  "organization/Read",
  { success: SnapshotResult }
) {}

export class CreateOrganization extends Command.Service<CreateOrganization>()(
  "organization/Create",
  { args: createArgs, success: SnapshotResult }
) {}

export class SetActiveOrganization extends Command.Service<SetActiveOrganization>()(
  "organization/Switch",
  { args: switchArgs, success: SnapshotResult }
) {}

export const organizationCommandsLayer = (commands: OrganizationCommands) =>
  Layer.mergeAll(
    slugCheckLayer(commands.checkSlug),
    ReadOrganizations.toLayer(() => settle(commands.read())),
    CreateOrganization.toLayer(({ slug, ...input }) =>
      settle(
        slug === undefined
          ? createWithGeneratedSlug(input, (resolved) =>
              commands.create(resolved)
            )
          : commands.create({ ...input, slug })
      )
    ),
    SetActiveOrganization.toLayer((input) =>
      settle(commands.switchActive(input))
    )
  )
