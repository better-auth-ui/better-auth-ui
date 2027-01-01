import { Effect } from "effect"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { expect, it } from "vitest"
import {
  EditMemberRolesDialog,
  MemberRoleEditorEvent
} from "./edit-member-roles-dialog"
import {
  MemberRoleRead,
  MemberRoleUpdate,
  ReadMemberRole,
  UpdateMemberRole
} from "./member-role-commands"

const target = { organizationId: "opened", memberId: "member" }
const props = {
  ...target,
  roles: { owner: "Lead", admin: "Maintainer", member: "Contributor" }
}
const single = {
  ...target,
  assignableRoles: ["owner", "admin", "member"],
  roles: ["member"],
  ownerRequired: false,
  allowMultipleRoles: false
} as const
const open = HtmlLocator.role("button", { name: "Change role" })
const dialog = HtmlLocator.role("dialog", { name: "Change role" })
const form = Locator.tag("form")
const alert = HtmlLocator.role("alert")

it("reads the live assignment again on opening and exposes no stale grant", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(EditMemberRolesDialog, props)
        scene
          .expectExact(ReadMemberRole.make(target))
          .resolve(
            ReadMemberRole,
            MemberRoleRead.Loaded({ capability: single })
          )
          .fire(open, "click", {})
          .expectExact(ReadMemberRole.make(target))
          .resolve(ReadMemberRole, MemberRoleRead.Denied())
          .expect(alert)
          .toHaveText(
            "You do not have permission to change this member’s role."
          )
          .expectExact()
        expect(
          scene.current.all(
            HtmlLocator.role("button", { name: "Save changes" })
          )
        ).toHaveLength(0)
      })
    )
  ))

it("sends canonical single roles despite configured labels, preserves the choice on mismatch, and emits only a matching receipt", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(EditMemberRolesDialog, props)
        const preflight = MemberRoleRead.Loaded({ capability: single })
        const requested = { ...target, roles: ["admin"] } as const
        scene
          .resolve(ReadMemberRole, preflight)
          .fire(open, "click", {})
          .resolve(ReadMemberRole, preflight)
          .expect(dialog)
          .toExist()
          .fire(HtmlLocator.role("radio", { name: "Maintainer" }), "change", {})
          .fire(form, "submit", {})
          .expectExact(UpdateMemberRole.make(requested))
          .resolve(
            UpdateMemberRole,
            MemberRoleUpdate.Confirmed({
              receipt: { ...requested, memberId: "other" }
            })
          )
          .expect(alert)
          .toHaveText("Could not confirm the role update.")
          .expectExact()
          .fire(form, "submit", {})
          .expectExact(UpdateMemberRole.make(requested))
          .resolve(
            UpdateMemberRole,
            MemberRoleUpdate.Confirmed({ receipt: requested })
          )
          .emitted(
            MemberRoleEditorEvent.UpdatedMemberRole({ receipt: requested })
          )
          .expectExact(ReadMemberRole.make(target))
          .resolve(ReadMemberRole, MemberRoleRead.Denied())
          .resolve(HtmlCommand.Focus, { found: true })
          .expectExact()
        expect(scene.current.all(dialog)).toHaveLength(0)
      })
    )
  ))

it("keeps the protected owner in an ordered multiple selection", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(EditMemberRolesDialog, props)
        const protectedOwner = MemberRoleRead.Loaded({
          capability: {
            ...single,
            roles: ["owner"],
            ownerRequired: true,
            allowMultipleRoles: true
          }
        })
        scene
          .resolve(ReadMemberRole, protectedOwner)
          .fire(open, "click", {})
          .resolve(ReadMemberRole, protectedOwner)
          .expect(Locator.text("The last owner must keep the Owner role."))
          .toExist()
          .fire(HtmlLocator.role("checkbox", { name: "Lead" }), "change", {})
          .fire(form, "submit", {})
          .expectExact()
          .fire(
            HtmlLocator.role("checkbox", { name: "Maintainer" }),
            "change",
            {}
          )
          .fire(
            HtmlLocator.role("checkbox", { name: "Contributor" }),
            "change",
            {}
          )
          .fire(form, "submit", {})
          .expectExact(
            UpdateMemberRole.make({
              ...target,
              roles: ["owner", "admin", "member"]
            })
          )
          .resolve(UpdateMemberRole, MemberRoleUpdate.LastOwner())
          .expect(alert)
          .toHaveText("The last owner must keep the Owner role.")
        expect(
          scene.current.all(
            HtmlLocator.role("button", { name: "Save changes" })
          )
        ).toHaveLength(0)
      })
    )
  ))
