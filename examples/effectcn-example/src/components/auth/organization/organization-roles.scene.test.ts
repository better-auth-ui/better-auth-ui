import { Deferred, Effect, Layer, Redacted } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { expect, it } from "vitest"
import { resolveOrganizationRoutes } from "../../../organization-route-config"
import {
  DynamicRoleResult,
  ReadDynamicRoleCatalogue,
  type DynamicRoleCatalogue
} from "./dynamic-role-commands"
import {
  CreateDynamicRole,
  DynamicRoleCreateResult,
  DynamicRoleOptionsResult,
  ReadDynamicRoleOptions,
  type DynamicRoleDraft
} from "./dynamic-role-create-commands"
import {
  DeleteDynamicRole,
  DynamicRoleDeleteOptionsResult,
  DynamicRoleDeleteResult,
  ReadDynamicRoleDeleteOptions,
  type DynamicRoleDeleteScope
} from "./dynamic-role-delete-commands"
import {
  DynamicRoleDetailResult,
  DynamicRoleUpdateResult,
  ReadDynamicRoleDetail,
  UpdateDynamicRole,
  type DynamicRoleEditScope
} from "./dynamic-role-edit-commands"
import { OrganizationRoles } from "./organization-roles"

const north = { organizationId: "opened-north" }
const south = { organizationId: "opened-south" }
const reporting = {
  id: "reporting-north",
  role: "reporting",
  permissionCount: 2
}
const billing = { id: "billing-south", role: "billing", permissionCount: 0 }
const loaded = (catalogue: typeof DynamicRoleCatalogue.Type) =>
  DynamicRoleResult.Loaded({ catalogue: Redacted.make(catalogue) })
const table = HtmlLocator.role("table", { name: "Dynamic roles" })
const status = HtmlLocator.role("status")
const alert = HtmlLocator.role("alert")
const refresh = HtmlLocator.role("button", { name: "Refresh roles" })
it("recognizes the canonical Roles path only with opt-in and preserves Settings and People URLs", () => {
  const defaultRoutes = resolveOrganizationRoutes()
  const enabled = { rolesEnabled: true } as const
  const routes = resolveOrganizationRoutes(enabled)
  for (const current of [defaultRoutes, routes]) {
    expect(current.read("/organization/@north/settings")).toStrictEqual({
      slug: "north",
      page: "settings"
    })
    expect(current.read("/organization/@north/people")).toStrictEqual({
      slug: "north",
      page: "people"
    })
  }
  expect(defaultRoutes.read("/organization/@north/roles")).toBeUndefined()
  expect(routes.read("/organization/@north/roles")).toStrictEqual({
    slug: "north",
    page: "roles"
  })
  expect(routes.href("north", "roles")).toBe("/organization/@north/roles")
  expect(
    resolveOrganizationRoutes({
      viewPaths: { organization: { settings: "roles" } }
    }).read("/organization/@north/roles")
  ).toStrictEqual({ slug: "north", page: "settings" })
  expect(() =>
    resolveOrganizationRoutes({
      ...enabled,
      viewPaths: { organization: { settings: "roles" } }
    })
  ).toThrow("Invalid organization view paths")
})

const reportName = Locator.text("reporting", { exact: true })
const billName = Locator.text("billing", { exact: true })

function readHarness(createEnabled = false) {
  const reads: {
    organizationId: string
    reply: Deferred.Deferred<typeof DynamicRoleResult.Type>
  }[] = []
  const options: {
    organizationId: string
    reply: Deferred.Deferred<typeof DynamicRoleOptionsResult.Type>
  }[] = []
  const writes: {
    organizationId: string
    body: typeof DynamicRoleDraft.Type
    reply: Deferred.Deferred<typeof DynamicRoleCreateResult.Type>
  }[] = []
  const details: {
    scope: typeof DynamicRoleEditScope.Type
    reply: Deferred.Deferred<typeof DynamicRoleDetailResult.Type>
  }[] = []
  const updates: {
    scope: typeof DynamicRoleEditScope.Type
    permission: unknown
    reply: Deferred.Deferred<typeof DynamicRoleUpdateResult.Type>
  }[] = []
  const deletionOptions: {
    organizationId: string
    reply: Deferred.Deferred<typeof DynamicRoleDeleteOptionsResult.Type>
  }[] = []
  const deletes: {
    scope: typeof DynamicRoleDeleteScope.Type
    reply: Deferred.Deferred<typeof DynamicRoleDeleteResult.Type>
  }[] = []
  return {
    layer: Layer.mergeAll(
      TestHost.layer(),
      ReadDynamicRoleDeleteOptions.toLayer(({ organizationId }) =>
        Effect.gen(function* () {
          const reply =
            yield* Deferred.make<typeof DynamicRoleDeleteOptionsResult.Type>()
          deletionOptions.push({ organizationId, reply })
          return yield* Deferred.await(reply)
        })
      ),
      DeleteDynamicRole.toLayer((scope) =>
        Effect.gen(function* () {
          const reply =
            yield* Deferred.make<typeof DynamicRoleDeleteResult.Type>()
          deletes.push({ scope, reply })
          return yield* Deferred.await(reply)
        })
      ),
      ReadDynamicRoleDetail.toLayer((scope) =>
        Effect.gen(function* () {
          const reply =
            yield* Deferred.make<typeof DynamicRoleDetailResult.Type>()
          details.push({ scope, reply })
          return yield* Deferred.await(reply)
        })
      ),
      UpdateDynamicRole.toLayer(({ organizationId, roleId, permission }) =>
        Effect.gen(function* () {
          const reply =
            yield* Deferred.make<typeof DynamicRoleUpdateResult.Type>()
          updates.push({
            scope: { organizationId, roleId },
            permission: Redacted.value(permission),
            reply
          })
          return yield* Deferred.await(reply)
        })
      ),
      ReadDynamicRoleOptions.toLayer(({ organizationId }) => {
        if (!createEnabled)
          return Effect.succeed(DynamicRoleOptionsResult.Denied())
        return Effect.gen(function* () {
          const reply =
            yield* Deferred.make<typeof DynamicRoleOptionsResult.Type>()
          options.push({ organizationId, reply })
          return yield* Deferred.await(reply)
        })
      }),
      CreateDynamicRole.toLayer(({ organizationId, draft }) =>
        Effect.gen(function* () {
          const reply =
            yield* Deferred.make<typeof DynamicRoleCreateResult.Type>()
          writes.push({ organizationId, body: Redacted.value(draft), reply })
          return yield* Deferred.await(reply)
        })
      ),
      ReadDynamicRoleCatalogue.toLayer(({ organizationId }) =>
        Effect.gen(function* () {
          const reply = yield* Deferred.make<typeof DynamicRoleResult.Type>()
          reads.push({ organizationId, reply })
          return yield* Deferred.await(reply)
        })
      )
    ),
    editReads: () => details.map(({ scope }) => scope),
    updates: () =>
      updates.map(({ scope, permission }) => ({ ...scope, permission })),
    detailReply: (
      index: number,
      result: typeof DynamicRoleDetailResult.Type
    ) => {
      const request = details[index]
      if (!request) throw new Error(`Missing detail request ${index}`)
      return Deferred.succeed(request.reply, result)
    },
    updateReply: (result: typeof DynamicRoleUpdateResult.Type) => {
      const request = updates[0]
      if (!request) throw new Error("Missing update request")
      return Deferred.succeed(request.reply, result)
    },
    deleteRequests: () => deletes.map(({ scope }) => scope),
    eligibilityIds: () =>
      deletionOptions.map(({ organizationId }) => organizationId),
    eligibilityReply: (
      index: number,
      result: typeof DynamicRoleDeleteOptionsResult.Type
    ) => {
      const request = deletionOptions[index]
      if (!request) throw new Error(`Missing eligibility request ${index}`)
      return Deferred.succeed(request.reply, result)
    },
    deleteReply: (result: typeof DynamicRoleDeleteResult.Type) => {
      const request = deletes[0]
      if (!request) throw new Error("Missing deletion request")
      return Deferred.succeed(request.reply, result)
    },
    ids: () => reads.map(({ organizationId }) => organizationId),
    optionsIds: () => options.map(({ organizationId }) => organizationId),
    writes: () =>
      writes.map(({ organizationId, body }) => ({ organizationId, body })),
    optionsReply: (
      index: number,
      result: typeof DynamicRoleOptionsResult.Type
    ) => {
      const read = options[index]
      if (!read) throw new Error(`Missing options request ${index}`)
      return Deferred.succeed(read.reply, result)
    },
    writeReply: (result: typeof DynamicRoleCreateResult.Type) => {
      const write = writes[0]
      if (!write) throw new Error("Missing create role request")
      return Deferred.succeed(write.reply, result)
    },
    reply: (index: number, result: typeof DynamicRoleResult.Type) => {
      const read = reads[index]
      if (!read) throw new Error(`Missing catalogue request ${index}`)
      return Deferred.succeed(read.reply, result)
    }
  }
}

const create = HtmlLocator.role("button", { name: "Create role" })
const form = HtmlLocator.role("form", { name: "Create role" })
const nameField = HtmlLocator.label("Name")
const grant = HtmlLocator.role("checkbox", { name: "invitation: create" })
const optionsFor = (scope: typeof north) =>
  DynamicRoleOptionsResult.Loaded({
    options: Redacted.make({
      ...scope,
      permissions: { invitation: ["create"] }
    })
  })

it("loads create options without list access, submits one offered grant, and reports only the confirmed name", () => {
  const reads = readHarness(true)
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationRoles, north)
        yield* reads.optionsReply(0, optionsFor(north))
        yield* play.expect(create).toExist()
        yield* play.click(create)
        yield* play.type(nameField, "  Reporting  ")
        yield* play.click(grant)
        yield* play
          .expect(HtmlLocator.role("checkbox", { name: "invitation: cancel" }))
          .toBeAbsent()
        yield* play.submit(form)
        yield* play.submit(form)
        expect(reads.writes()).toStrictEqual([
          {
            ...north,
            body: { role: "Reporting", permission: { invitation: ["create"] } }
          }
        ])
        yield* reads.writeReply(
          DynamicRoleCreateResult.Created({
            receipt: Redacted.make({
              ...north,
              role: { ...reporting, permissionCount: 1 }
            })
          })
        )
        yield* play
          .expect(Locator.text("Role created: reporting.", { exact: true }))
          .toExist()
        yield* reads.reply(0, DynamicRoleResult.Denied())
        yield* play.expect(table).toBeAbsent()
        expect(reads.ids()).toStrictEqual([north.organizationId])
        expect(reads.optionsIds()).toStrictEqual([north.organizationId])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

it("labels only server-offered choices in both dialogs without changing grant identifiers", () => {
  const reads = readHarness(true)
  const permissions = {
    invitation: {
      label: "Invitations",
      actions: { create: "Send invite", cancel: "Revoke" }
    }
  }
  const offered = HtmlLocator.role("checkbox", {
    name: "Invitations: Send invite"
  })
  const withheld = HtmlLocator.role("checkbox", { name: "Invitations: Revoke" })
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationRoles, {
          ...north,
          permissions
        })
        yield* reads.reply(0, loaded({ ...north, roles: [reporting] }))
        yield* reads.optionsReply(0, optionsFor(north))
        yield* play.click(create)
        yield* play.expect(offered).toExist()
        yield* play.expect(withheld).toBeAbsent()
        yield* play.click(HtmlLocator.role("button", { name: "Cancel" }))
        yield* play.click(
          HtmlLocator.role("button", { name: "View permissions for reporting" })
        )
        yield* reads.detailReply(
          0,
          DynamicRoleDetailResult.Loaded({
            detail: Redacted.make({
              ...north,
              role: { id: reporting.id, role: reporting.role, permission: {} },
              canUpdate: true,
              editablePermissions: { invitation: ["create"] }
            })
          })
        )
        yield* play.expect(withheld).toBeAbsent()
        yield* play.click(offered)
        yield* play.submit(
          HtmlLocator.role("form", { name: "Role permissions" })
        )
        expect(reads.updates()).toStrictEqual([
          {
            ...north,
            roleId: reporting.id,
            permission: { invitation: ["create"] }
          }
        ])
        expect(reads.writes()).toStrictEqual([])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

it("drops stale options on scope change and never treats a mismatched role receipt as success", () => {
  const reads = readHarness(true)
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationRoles, north)
        play.root.setProps(south)
        yield* TestHost.settle
        yield* reads.optionsReply(0, optionsFor(north))
        yield* play.expect(create).toBeAbsent()
        yield* reads.optionsReply(1, optionsFor(north))
        yield* play.expect(create).toBeAbsent()
        yield* play.click(
          HtmlLocator.role("button", { name: "Refresh create options" })
        )
        yield* reads.optionsReply(2, optionsFor(south))
        yield* reads.reply(1, loaded({ ...south, roles: [] }))
        yield* play.click(create)
        yield* play.type(nameField, "Auditing")
        yield* play.submit(form)
        yield* reads.writeReply(
          DynamicRoleCreateResult.Created({
            receipt: Redacted.make({
              ...north,
              role: { id: "created", role: "auditing", permissionCount: 0 }
            })
          })
        )
        yield* play
          .expect(alert)
          .toHaveText(
            "Could not confirm role creation. Check whether the role exists before trying again."
          )
        yield* play.expect(nameField).toHaveValue("Auditing")
        yield* play.submit(form)
        yield* reads.reply(2, loaded({ ...south, roles: [] }))
        expect(reads.writes()).toStrictEqual([
          { ...south, body: { role: "Auditing", permission: {} } }
        ])
        expect(reads.ids()).toStrictEqual([
          north.organizationId,
          south.organizationId,
          south.organizationId
        ])
        expect(reads.optionsIds()).toStrictEqual([
          north.organizationId,
          south.organizationId,
          south.organizationId
        ])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

it("treats empty offered grants as editable but requires explicit clear and removal acknowledgment", () => {
  const reads = readHarness()
  const scope = { ...north, roleId: reporting.id }
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationRoles, north)
        yield* reads.reply(0, loaded({ ...north, roles: [reporting] }))
        yield* play.click(
          HtmlLocator.role("button", { name: "View permissions for reporting" })
        )
        yield* reads.detailReply(
          0,
          DynamicRoleDetailResult.Loaded({
            detail: Redacted.make({
              ...north,
              role: {
                id: reporting.id,
                role: reporting.role,
                permission: { invitation: ["cancel"] }
              },
              canUpdate: true,
              editablePermissions: {}
            })
          })
        )
        const editorForm = HtmlLocator.role("form", {
          name: "Role permissions"
        })
        const save = HtmlLocator.role("button", { name: "Save changes" })
        const name = HtmlLocator.label("Role name")
        yield* play.expect(name).toHaveValue("reporting")
        yield* play
          .expect(
            Locator.text("No permission grants are available to delegate.", {
              exact: true
            })
          )
          .toExist()
        yield* play
          .expect(Locator.text("invitation: cancel", { exact: true }))
          .toExist()
        yield* play.expect(save).toBeDisabled()
        yield* play.submit(editorForm)
        yield* play.click(HtmlLocator.role("button", { name: "Clear grants" }))
        yield* play.submit(editorForm)
        expect(reads.updates()).toStrictEqual([])
        yield* play.click(
          HtmlLocator.role("checkbox", {
            name: "Remove unavailable grants on save"
          })
        )
        yield* play.submit(editorForm)
        yield* play.submit(editorForm)
        expect(reads.updates()).toStrictEqual([{ ...scope, permission: {} }])
        yield* reads.updateReply(
          DynamicRoleUpdateResult.Updated({
            receipt: { ...scope, roleId: "wrong-role", action: "update" }
          })
        )
        yield* reads.detailReply(1, DynamicRoleDetailResult.Denied())
        yield* play.expect(name).toBeAbsent()
        yield* play.expect(save).toBeAbsent()
        yield* play
          .expect(
            Locator.text(
              "You no longer have access to this role’s permissions.",
              { exact: true }
            )
          )
          .toExist()
        yield* play
          .expect(
            Locator.text(
              "Could not confirm the update. No update was retried.",
              { exact: true }
            )
          )
          .toExist()
        yield* play.submit(editorForm)
        expect(reads.updates()).toStrictEqual([{ ...scope, permission: {} }])
        expect(reads.editReads()).toStrictEqual([scope, scope])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

const view = (role: string) =>
  HtmlLocator.role("button", { name: `Delete role ${role}` })

it("fails closed on missing, denied or wrong-scope eligibility and only enables known eligible rows", () => {
  const reads = readHarness()

  const catalogue = loaded({
    ...north,
    roles: [
      reporting,
      billing,
      { id: "protected", role: "protected", permissionCount: 0 }
    ]
  })
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationRoles, north)
        yield* reads.reply(0, catalogue)
        yield* play.expect(view("reporting")).toBeAbsent()
        yield* reads.eligibilityReply(
          0,
          DynamicRoleDeleteOptionsResult.Denied()
        )
        yield* play.expect(view("reporting")).toBeAbsent()
        yield* play.click(refresh)
        yield* reads.eligibilityReply(
          1,
          DynamicRoleDeleteOptionsResult.Loaded({
            options: Redacted.make({
              ...south,
              eligibleByRoleId: { [reporting.id]: true }
            })
          })
        )
        yield* reads.reply(1, catalogue)
        yield* play.expect(view("reporting")).toBeAbsent()
        yield* play.click(refresh)
        yield* reads.eligibilityReply(
          2,
          DynamicRoleDeleteOptionsResult.Loaded({
            options: Redacted.make({
              ...north,
              eligibleByRoleId: {
                [reporting.id]: true,
                protected: false,
                foreign: true
              }
            })
          })
        )
        yield* reads.reply(2, catalogue)
        yield* play.expect(view("reporting")).toBeDisabled(false)
        yield* play.expect(view("protected")).toBeDisabled()
        yield* play.expect(view("billing")).toBeDisabled()
        yield* play.expect(view("foreign")).toBeAbsent()
        expect(reads.eligibilityIds()).toStrictEqual([
          north.organizationId,
          north.organizationId,
          north.organizationId
        ])
        expect(reads.deleteRequests()).toStrictEqual([])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

it.each([
  {
    result: DynamicRoleDeleteResult.Denied(),
    message: "You no longer have access to delete this role."
  },
  {
    result: DynamicRoleDeleteResult.Deleted({
      receipt: { ...south, roleId: reporting.id, action: "delete" }
    }),
    message:
      "Could not confirm deletion. Check the refreshed role list before trying again."
  }
])(
  "clears the selected name and rechecks without replay after $result._tag",
  ({ result, message }) => {
    const reads = readHarness()
    return Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const play = yield* HtmlPlay.make(OrganizationRoles, north)
          yield* reads.reply(0, loaded({ ...north, roles: [reporting] }))
          yield* reads.eligibilityReply(
            0,
            DynamicRoleDeleteOptionsResult.Loaded({
              options: Redacted.make({
                ...north,
                eligibleByRoleId: { [reporting.id]: true }
              })
            })
          )
          yield* play.click(
            HtmlLocator.role("button", { name: "Delete role reporting" })
          )
          const dialog = HtmlLocator.role("alertdialog", {
            name: "Delete role"
          })
          const deleteForm = HtmlLocator.role("form", { name: "Delete role" })
          yield* play.expect(Locator.inside(dialog, reportName)).toExist()
          yield* play.submit(deleteForm)
          yield* play.submit(deleteForm)
          yield* reads.deleteReply(result)
          yield* play.expect(Locator.inside(dialog, reportName)).toBeAbsent()
          yield* play.expect(Locator.inside(dialog, alert)).toHaveText(message)
          yield* reads.reply(1, DynamicRoleResult.Denied())
          yield* reads.eligibilityReply(
            1,
            DynamicRoleDeleteOptionsResult.Denied()
          )
          yield* play.submit(deleteForm)
          yield* play.expect(table).toBeAbsent()
          yield* play
            .expect(Locator.text("Role deleted.", { exact: true }))
            .toBeAbsent()
          expect(reads.ids()).toStrictEqual([
            north.organizationId,
            north.organizationId
          ])
          expect(reads.eligibilityIds()).toStrictEqual([
            north.organizationId,
            north.organizationId
          ])
          expect(reads.deleteRequests()).toStrictEqual([
            { ...north, roleId: reporting.id }
          ])
        })
      ).pipe(Effect.provide(reads.layer))
    )
  }
)

it("shows a named table with role names and counts only after the opened scope is read", () => {
  const reads = readHarness()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationRoles, north)
        yield* play
          .expect(HtmlLocator.role("heading", { name: "Roles" }))
          .toExist()
        yield* play.expect(status).toHaveText("Loading dynamic roles…")
        yield* play.expect(table).toBeAbsent()
        yield* reads.reply(0, loaded({ ...north, roles: [reporting] }))
        yield* play.expect(table).toExist()
        yield* play
          .expect(HtmlLocator.role("columnheader", { name: "Role name" }))
          .toExist()
        yield* play
          .expect(HtmlLocator.role("columnheader", { name: "Permissions" }))
          .toExist()
        yield* play.expect(Locator.inside(table, reportName)).toExist()
        yield* play
          .expect(Locator.inside(table, Locator.text("2", { exact: true })))
          .toExist()
        for (const name of ["owner", "admin", "member"]) {
          yield* play.expect(Locator.text(name, { exact: true })).toBeAbsent()
        }
        yield* play
          .expect(HtmlLocator.role("button", { name: "Create role" }))
          .toBeAbsent()
        expect(reads.ids()).toStrictEqual([north.organizationId])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

it("clears old roles on scope changes, ignores late responses, and retries a mismatched scope without reusing it", () => {
  const reads = readHarness()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationRoles, north)
        yield* reads.reply(0, loaded({ ...north, roles: [reporting] }))
        yield* play.expect(reportName).toExist()
        yield* play.click(refresh)
        play.root.setProps(south)
        yield* TestHost.settle
        yield* play.expect(status).toHaveText("Loading dynamic roles…")
        yield* play.expect(reportName).toBeAbsent()
        yield* reads.reply(1, loaded({ ...north, roles: [reporting] }))
        yield* play.expect(reportName).toBeAbsent()
        yield* reads.reply(2, loaded({ ...north, roles: [reporting] }))
        yield* play.expect(alert).toHaveText("Could not load dynamic roles.")
        yield* play.expect(table).toBeAbsent()
        yield* play.click(refresh)
        yield* reads.reply(3, loaded({ ...south, roles: [billing] }))
        yield* play.expect(billName).toExist()
        yield* play.expect(reportName).toBeAbsent()
        expect(reads.ids()).toStrictEqual([
          north.organizationId,
          north.organizationId,
          south.organizationId,
          south.organizationId
        ])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})

it("hides cached data while hidden, rechecks on return, and separates denial from an authorized empty catalogue", () => {
  const reads = readHarness()
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(OrganizationRoles, north)
        yield* reads.reply(0, loaded({ ...north, roles: [reporting] }))
        yield* play.expect(reportName).toExist()
        yield* TestHost.setVisible(false)
        yield* play.expect(table).toBeAbsent()
        expect(reads.ids()).toStrictEqual([north.organizationId])
        yield* TestHost.setVisible(true)
        yield* play.expect(status).toHaveText("Loading dynamic roles…")
        yield* reads.reply(1, DynamicRoleResult.Denied())
        yield* play
          .expect(alert)
          .toHaveText(
            "You do not have access to dynamic roles for this organization."
          )
        yield* play.expect(reportName).toBeAbsent()
        yield* play.click(refresh)
        yield* reads.reply(2, loaded({ ...north, roles: [] }))
        yield* play.expect(status).toHaveText("No dynamic roles yet.")
        yield* play.expect(table).toBeAbsent()
        yield* play.expect(alert).toBeAbsent()
        expect(reads.ids()).toStrictEqual([
          north.organizationId,
          north.organizationId,
          north.organizationId
        ])
      })
    ).pipe(Effect.provide(reads.layer))
  )
})
