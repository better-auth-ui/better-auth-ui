import { Effect, Layer, Redacted } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { expect, it } from "vitest"
import {
  CreateDynamicRole,
  DynamicRoleOptionsResult,
  ReadDynamicRoleOptions
} from "./dynamic-role-create-commands"
import { DynamicRoleCreateAction } from "./dynamic-role-create-dialog"
import {
  DynamicRoleDetailResult,
  ReadDynamicRoleDetail,
  UpdateDynamicRole
} from "./dynamic-role-edit-commands"
import { DynamicRoleEditDialog } from "./dynamic-role-edit-dialog"

const organizationId = "north"
const roleId = "reviewer"
const permissionLabels = {
  report: { label: "Reports", actions: { read: "View", publish: "Publish" } },
  invoice: { actions: { pay: "Pay" } }
}
const choices = { report: ["read", "export"] }
const checkbox = (name: string) => HtmlLocator.role("checkbox", { name })

it("labels only offered create choices and sends their canonical keys", () => {
  const writes: unknown[] = []
  const props = { organizationId, permissionLabels }
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DynamicRoleCreateAction, props)
        yield* play.click(HtmlLocator.role("button", { name: "Create role" }))
        yield* play.expect(checkbox("Reports: Publish")).toBeAbsent()
        yield* play.expect(checkbox("invoice: Pay")).toBeAbsent()
        yield* play.expect(checkbox("Reports: export")).toExist()
        yield* play.click(checkbox("Reports: View"))
        yield* play.type(HtmlLocator.label("Name"), "Reader")
        yield* play.submit(HtmlLocator.role("form", { name: "Create role" }))
        expect(writes).toStrictEqual([
          { role: "Reader", permission: { report: ["read"] } }
        ])
      })
    ).pipe(
      Effect.provide(
        Layer.mergeAll(
          TestHost.layer(),
          ReadDynamicRoleOptions.toLayer(() =>
            Effect.succeed(
              DynamicRoleOptionsResult.Loaded({
                options: Redacted.make({ organizationId, permissions: choices })
              })
            )
          ),
          CreateDynamicRole.toLayer(({ draft }) => {
            writes.push(Redacted.value(draft))
            return Effect.never
          })
        )
      )
    )
  )
})

it("retains existing editable grants on a permission-only edit", () => {
  const writes: unknown[] = []
  const props = { organizationId, roleId, permissionLabels }
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(DynamicRoleEditDialog, props)
        yield* play.expect(checkbox("Reports: View")).toExist()
        yield* play.expect(checkbox("Reports: Publish")).toBeAbsent()
        yield* play.click(checkbox("Reports: export"))
        yield* play.submit(
          HtmlLocator.role("form", { name: "Role permissions" })
        )
        expect(writes).toStrictEqual([{ report: ["read", "export"] }])
      })
    ).pipe(
      Effect.provide(
        Layer.mergeAll(
          TestHost.layer(),
          ReadDynamicRoleDetail.toLayer(() =>
            Effect.succeed(
              DynamicRoleDetailResult.Loaded({
                detail: Redacted.make({
                  organizationId,
                  canUpdate: true,
                  editablePermissions: choices,
                  role: {
                    id: roleId,
                    role: roleId,
                    permission: { report: ["read"] }
                  }
                })
              })
            )
          ),
          UpdateDynamicRole.toLayer(({ permission }) => {
            writes.push(Redacted.value(permission))
            return Effect.never
          })
        )
      )
    )
  )
})
