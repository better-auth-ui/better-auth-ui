import { Effect, Option, Schema } from "effect"
import {
  matchesMemberRemovalTarget,
  MemberRemovalCapability,
  memberRemovalCommandsLayer,
  MemberRemovalRead,
  MemberRemovalReceipt,
  MemberRemovalResult,
  type MemberRemovalTarget
} from "./member-removal-commands"

const validId = (id: string) =>
  id.length > 0 && id.length <= 128 && !/[^\w-]/u.test(id)
const validTarget = ({
  organizationId,
  memberId
}: typeof MemberRemovalTarget.Type) =>
  validId(organizationId) && validId(memberId)
const decodeCapability = Schema.decodeUnknownOption(MemberRemovalCapability)
const decodeReceipt = Schema.decodeUnknownOption(MemberRemovalReceipt)

const request = (
  { organizationId, memberId }: typeof MemberRemovalTarget.Type,
  signal: AbortSignal,
  method: "GET" | "POST"
) =>
  fetch(
    `/api/auth/organization-settings/people/${encodeURIComponent(organizationId)}/remove-member/${encodeURIComponent(memberId)}`,
    {
      method,
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      signal,
      ...(method === "POST" && {
        headers: { "Content-Type": "application/json" },
        body: "{}"
      })
    }
  )

export const memberRemovalLiveLayer = () =>
  memberRemovalCommandsLayer({
    read: (target) =>
      Effect.tryPromise({
        try: async (signal) => {
          if (!validTarget(target)) return MemberRemovalRead.Unavailable()
          const response = await request(target, signal, "GET")
          if ([401, 403, 404].includes(response.status))
            return MemberRemovalRead.Denied()
          if (response.status !== 200) return MemberRemovalRead.Unavailable()
          const capability = decodeCapability(await response.json())
          return Option.isSome(capability) &&
            matchesMemberRemovalTarget(target, capability.value)
            ? MemberRemovalRead.Loaded({ capability: capability.value })
            : MemberRemovalRead.Unavailable()
        },
        catch: () => MemberRemovalRead.Unavailable()
      }).pipe(Effect.catch(Effect.succeed)),
    remove: (target) =>
      Effect.tryPromise({
        try: async (signal) => {
          if (!validTarget(target)) return MemberRemovalResult.Unavailable()
          const response = await request(target, signal, "POST")
          if ([401, 403, 404].includes(response.status))
            return MemberRemovalResult.Denied()
          if (response.status !== 200) return MemberRemovalResult.Unavailable()
          const receipt = decodeReceipt(await response.json())
          return Option.isSome(receipt) &&
            matchesMemberRemovalTarget(target, receipt.value)
            ? MemberRemovalResult.Confirmed({ receipt: receipt.value })
            : MemberRemovalResult.Unavailable()
        },
        catch: () => MemberRemovalResult.Unavailable()
      }).pipe(Effect.catch(Effect.succeed))
  })
