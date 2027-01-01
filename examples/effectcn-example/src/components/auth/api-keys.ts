import { Schema } from "effect"
import { Html } from "effect/ui/html"
import {
  makeOrganizationKeyScope,
  type OrganizationKeySettings
} from "./organization-api-keys/client"
import type { PersonalApiKeyAdapter } from "./personal-api-keys/client"
import { ActionProps } from "./personal-api-keys/definition"
import {
  makePendingApiKeys,
  makePersonalApiKeys
} from "./personal-api-keys/personal-api-keys"

const Props = Schema.Struct({
  ...ActionProps.fields,
  className: Schema.optionalKey(Schema.String),
  organizationId: Schema.optionalKey(Schema.String),
  isPending: Schema.optionalKey(Schema.Boolean)
})
export type ApiKeysProps = typeof Props.Type

export type ApiKeysBindings = {
  readonly personal?: PersonalApiKeyAdapter
  readonly organization?: OrganizationKeySettings
}

const Def = Html.component({
  name: "ApiKeys",
  props: Props,
  model: Schema.Null,
  message: Schema.Never
})

/** Bind once per session/organization/configuration revision. Mount the result with ApiKeysProps.
 * Organization settings supply the authenticated readAccess snapshot, not cosmetic action flags.
 * Omitting bindings deliberately renders unavailable rather than using an example route.
 */
export function makeApiKeys({ personal, organization }: ApiKeysBindings) {
  const Personal = personal && makePersonalApiKeys(personal)
  const boundId = organization?.organizationId
  const scoped = organization && makeOrganizationKeyScope(organization)
  const Organization = scoped && makePersonalApiKeys(scoped)
  const PendingPersonal = makePendingApiKeys(personal)
  const PendingUnbound = makePendingApiKeys()
  const PendingOrganization = scoped
    ? makePendingApiKeys(scoped)
    : PendingUnbound
  return Def.make({
    init: () => null,
    update: ($) => $.model,
    view: Def.view((h) => {
      const {
        organizationId,
        className,
        isPending,
        hideCreate,
        hideDelete,
        hideUpdate
      } = h.props
      const access =
        !isPending &&
        organizationId !== undefined &&
        organizationId === boundId &&
        scoped?.accessState()
      if (isPending || access === "pending") {
        const PendingScoped =
          organizationId === boundId ? PendingOrganization : PendingUnbound
        const Pending =
          organizationId === undefined ? PendingPersonal : PendingScoped
        return Pending(h, {
          key: "pending",
          props: {
            ...(className !== undefined && { className }),
            hideCreate: !!hideCreate || organizationId !== undefined
          }
        })
      }
      const Card =
        organizationId === undefined ? Personal : access && Organization
      if (!Card) {
        return h.section
          .class(className)
          .children("API key access unavailable.")
      }
      const props = {
        hideCreate: !!hideCreate || (!!access && !access.create),
        hideDelete: !!hideDelete || (!!access && !access.delete),
        hideUpdate: !!hideUpdate || (!!access && !access.update)
      }
      return Card(h, {
        key: JSON.stringify([organizationId, props]),
        props: { ...(className !== undefined && { className }), ...props }
      })
    })
  })
}

export const ApiKeys = makeApiKeys({})
