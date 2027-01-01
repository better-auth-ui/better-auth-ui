import { Effect, Option, Predicate, Schema } from "effect"
import {
  matchesMemberRoleTarget,
  MemberRoleCapability,
  memberRoleCommandsLayer,
  MemberRoleRead,
  MemberRoleReceipt,
  MemberRoleUpdate,
  sameMemberRoles,
  type MemberRoleTarget
} from "./member-role-commands"

const validId = (id: string) =>
  id.length > 0 && id.length <= 128 && !/[^\w-]/u.test(id)
const validTarget = ({
  organizationId,
  memberId
}: typeof MemberRoleTarget.Type) => validId(organizationId) && validId(memberId)
const decodeCapability = Schema.decodeUnknownOption(MemberRoleCapability)
const decodeReceipt = Schema.decodeUnknownOption(MemberRoleReceipt)

const request = (
  { organizationId, memberId }: typeof MemberRoleTarget.Type,
  signal: AbortSignal,
  body?: { readonly roles: typeof MemberRoleReceipt.Type.roles }
) =>
  fetch(
    `/api/auth/organization-settings/people/${encodeURIComponent(organizationId)}/member-roles/${encodeURIComponent(memberId)}`,
    {
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      signal,
      ...(body !== undefined && {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      })
    }
  )

export const memberRoleLiveLayer = () =>
  memberRoleCommandsLayer({
    read: (target) =>
      Effect.tryPromise({
        try: async (signal) => {
          if (!validTarget(target)) return MemberRoleRead.Unavailable()
          const response = await request(target, signal)
          if ([401, 403, 404].includes(response.status))
            return MemberRoleRead.Denied()
          if (response.status !== 200) return MemberRoleRead.Unavailable()
          const capability = decodeCapability(await response.json())
          return Option.isSome(capability) &&
            matchesMemberRoleTarget(target, capability.value)
            ? MemberRoleRead.Loaded({ capability: capability.value })
            : MemberRoleRead.Unavailable()
        },
        catch: () => MemberRoleRead.Unavailable()
      }).pipe(Effect.catch(Effect.succeed)),
    update: (input) =>
      Effect.tryPromise({
        try: async (signal) => {
          if (!validTarget(input) || Option.isNone(decodeReceipt(input))) {
            return MemberRoleUpdate.InvalidInput()
          }
          const response = await request(input, signal, { roles: input.roles })
          if (response.status === 400) return MemberRoleUpdate.InvalidInput()
          if (response.status === 403) {
            const body: unknown = await response.json().catch(() => undefined)
            return Predicate.isObject(body) && body["code"] === "LAST_OWNER"
              ? MemberRoleUpdate.LastOwner()
              : MemberRoleUpdate.Denied()
          }
          if (response.status === 401 || response.status === 404)
            return MemberRoleUpdate.Denied()
          if (response.status !== 200) return MemberRoleUpdate.Unavailable()
          const receipt = decodeReceipt(await response.json())
          return Option.isSome(receipt) &&
            matchesMemberRoleTarget(input, receipt.value) &&
            sameMemberRoles(input.roles, receipt.value.roles)
            ? MemberRoleUpdate.Confirmed({ receipt: receipt.value })
            : MemberRoleUpdate.Unavailable()
        },
        catch: () => MemberRoleUpdate.Unavailable()
      }).pipe(Effect.catch(Effect.succeed))
  })
