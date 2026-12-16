import assert from "node:assert/strict"
import {
  execFile,
  execFileSync,
  type ExecFileOptions
} from "node:child_process"
import { once } from "node:events"
import {
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile
} from "node:fs/promises"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { delimiter, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

function run(program: string, args: string[], options: ExecFileOptions) {
  return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    execFile(
      program,
      args,
      { ...options, encoding: "utf8" },
      (error, stdout, stderr) => {
        if (error) {
          reject(
            new Error(`${error.message}\n${stderr}${stdout}`, { cause: error })
          )
        } else {
          resolve({ stdout, stderr })
        }
      }
    )
  })
}
const example = fileURLToPath(new URL("../", import.meta.url))
const modules = fileURLToPath(
  new URL("../../../node_modules/", import.meta.url)
)
const docs = fileURLToPath(
  new URL(
    "../../../apps/docs/content/docs/effectcn/plugins/organization/",
    import.meta.url
  )
)
const servedPath = "/r/effectcn/namespace/"
const installedRoot = "src/components/auth/organization"
const views = [
  "accept-invitation",
  "change-organization-logo",
  "create-organization-dialog",
  "delete-organization-dialog",
  "invite-member-dialog",
  "leave-organization-dialog",
  "organization-danger-zone",
  "organization-invitations",
  "organization-members",
  "organization-people",
  "organization-profile",
  "organization-switcher",
  "organizations",
  "user-invitations"
]
const commandModules = [
  "commands",
  "lifecycle-commands",
  "lifecycle-dialog",
  "lifecycle-live",
  "profile-commands",
  "people-commands",
  "recipient-commands",
  "organization-slug-check"
]
const dialogRoots = [
  "lifecycle-live",
  "lifecycle-commands",
  "lifecycle-dialog",
  "logo-image",
  "presentation"
]
const rosterModules = [
  "people-roster",
  "people-table-sort",
  "people-table-preferences",
  "people-table-resend",
  "people-state",
  "bulk-cancel-invitations",
  "bulk-remove-members",
  "cancel-invitation",
  "cancel-invitation-commands"
] as const
const invitationModules = [
  "organization-invitations",
  "cancel-invitation-live"
] as const
const inviteMemberRoots = [
  "invite-member-dialog",
  "logo-image",
  "people-commands",
  "people-live",
  "resend-invitation-commands",
  "resend-invitation-live",
  "presentation"
] as const
const roleEditorModules = [
  "edit-member-roles-dialog",
  "member-role-commands",
  "member-role-live"
] as const
const memberRemovalModules = [
  "remove-member-dialog",
  "member-removal-commands",
  "member-removal-live"
] as const
const memberRoots = [
  ...inviteMemberRoots,
  "leave-organization-dialog",
  "lifecycle-dialog",
  "lifecycle-live",
  "lifecycle-commands",
  ...roleEditorModules,
  ...memberRemovalModules,
  "organization-members",
  ...rosterModules
] as const
const inviteMemberSnippet = {
  page: "invite-member-dialog",
  demos: ["inviteMemberDialogDemo", "multipleRoleInviteMemberDialogDemo"]
} as const
const membersSnippet = {
  page: "organization-members",
  demos: ["organizationMembersDemo", "pagedOrganizationMembersDemo"]
} as const
const roleEditorSnippet = {
  page: "organization-members",
  block: 1,
  demos: ["editMemberRolesDialogDemo"]
} as const
const memberRemovalSnippet = {
  page: "organization-members",
  block: 2,
  demos: ["removeMemberDialogDemo"]
} as const
const invitationsSnippet = {
  page: "organization-invitations",
  demos: ["organizationInvitationsDemo"]
} as const
const peopleSnippet = {
  page: "organization-people",
  demos: ["organizationPeopleDemo", "pagedOrganizationPeopleDemo"]
} as const
const dynamicRoleModules = [
  "organization-roles",
  "dynamic-role-commands",
  "dynamic-role-create-commands",
  "dynamic-role-create-dialog",
  "dynamic-role-delete-commands",
  "dynamic-role-delete-dialog",
  "dynamic-role-delete-live",
  "dynamic-role-edit-commands",
  "dynamic-role-edit-dialog",
  "dynamic-role-edit-live",
  "dynamic-role-permission-labels",
  "dynamic-role-live"
] as const
const rolesSnippet = {
  page: "organization-roles",
  demos: ["organizationRolesDemo"]
} as const
const logoEditorRoots = [
  "change-organization-logo",
  "commands",
  "live",
  "organization-slug-check",
  "logo-image",
  "logo-upload",
  "logo-view",
  "presentation",
  "profile-commands",
  "profile-definition",
  "profile-editor",
  "profile-live",
  "profile-view"
]
const cases = [
  {
    item: "organization-plugin",
    roots: [
      ...views,
      ...commandModules,
      ...rosterModules,
      ...roleEditorModules,
      ...memberRemovalModules,
      ...dynamicRoleModules,
      "cancel-invitation-live",
      "organization-plugin",
      "index"
    ],
    snippets: [
      inviteMemberSnippet,
      membersSnippet,
      roleEditorSnippet,
      memberRemovalSnippet,
      invitationsSnippet,
      peopleSnippet,
      rolesSnippet
    ],
    usage: `import { Context, Effect, Layer, Option, type Scope } from "effect"
import { Command, Query, Renderer } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"
import { mountOrganizationPage, mountOrganizationSwitcher, mountOrganizationsSettings, organizationAuthViewPaths, organizationCommandsLive, organizationPlugin, readOrganizationOptions, resolveOrganizationAuthViewPaths } from "./${installedRoot}/organization-plugin"
import { AcceptInvitation, AcceptInvitationEvent, OrganizationDangerZone, organizationPlugin as fromBarrel, resolveOrganizationRoutes, type AcceptInvitationProps } from "./${installedRoot}/index"
import { DeleteOrganizationDialog } from "./${installedRoot}/delete-organization-dialog"
import { LeaveOrganizationDialog } from "./${installedRoot}/leave-organization-dialog"
import type { ReadDynamicRoleCatalogue } from "./${installedRoot}/dynamic-role-commands"
import type { CreateDynamicRole } from "./${installedRoot}/dynamic-role-create-commands"
import { LifecycleCapabilityResult, ReadOrganizationLifecycle } from "./${installedRoot}/lifecycle-commands"
if (fromBarrel !== organizationPlugin) throw new Error("Expected the same factory in the barrel")
if (organizationAuthViewPaths.acceptInvitation !== "accept-invitation") throw new Error("Expected the canonical invitation segment without a plugin instance")
const invitation: AcceptInvitationProps = { invitationId: "pending" }
if (typeof AcceptInvitation !== "function" || AcceptInvitationEvent.Accepted(invitation).invitationId !== invitation.invitationId) throw new Error("Expected the public AcceptInvitation API")
class Settings extends Context.Service<Settings, { readonly plugins: readonly { id: string }[] }>()("Settings") {}
const configured = await Effect.runPromise(Settings.pipe(
  Effect.map(readOrganizationOptions),
  Effect.provide(Layer.succeed(Settings, { plugins: [organizationPlugin({ slug: "north-studio", slugPrefix: "~", checkSlug: false, logo: { enabled: false }, viewPaths: { auth: { acceptInvitation: "join-workspace" }, settings: { organizations: "workspaces" }, organization: { settings: "profile" } } })] }))
))
if (configured.slug !== "north-studio" || configured.slugPrefix !== "~" || configured.logo?.enabled !== false || configured.checkSlug !== false) throw new Error("Expected configured Organization options")
const enabled = readOrganizationOptions({ plugins: [organizationPlugin({ logo: { enabled: true } })] })
if (enabled.logo?.enabled !== true) throw new Error("Expected explicit logo enablement")
const routes = resolveOrganizationRoutes(configured)
if (routes.acceptInvitationHref !== "/auth/join-workspace") throw new Error("Expected configured Accept Invitation href")
if (routes.organizationsHref !== "/settings/workspaces") throw new Error("Expected canonical organizations href")
if (routes.href("north-studio", "settings") !== "/organization/~north-studio/profile") throw new Error("Expected canonical settings href")
if (routes.read("/organization/~north-studio/settings")?.page !== "settings") throw new Error("Expected legacy settings alias")
const defaults = readOrganizationOptions({ plugins: [] })
if (defaults.slug !== null || defaults.slugPrefix !== "@" || defaults.logo !== undefined) throw new Error("Expected default Organization options")
if (resolveOrganizationRoutes(defaults).acceptInvitationHref !== "/auth/accept-invitation") throw new Error("Expected default Accept Invitation href")
if (resolveOrganizationAuthViewPaths(configured.viewPaths).acceptInvitation !== "join-workspace") throw new Error("Expected the configured segment without a plugin instance")
const root = {} as HTMLElement
const settingsRoots = { list: root, inbox: root }
const pageRoots = { outlet: root, dangerZone: root }
const page = { page: "settings", slug: "north-studio", organizationId: "opened", organizationName: "North Studio" } as const
for (const mount of [
  mountOrganizationSwitcher(root, { organizationOptions: configured }),
  mountOrganizationsSettings(settingsRoots, configured),
  mountOrganizationPage(pageRoots, { page, organizationOptions: configured }),
  mountOrganizationPage(pageRoots, { page: { ...page, page: "people" }, organizationOptions: configured })
]) {
  if (!Layer.isLayer(mount)) throw new Error("Expected an unlaunched mount layer")
}
for (const component of [OrganizationDangerZone, LeaveOrganizationDialog, DeleteOrganizationDialog]) {
  if (typeof component !== "function") throw new Error("Expected the public lifecycle component")
}
const opened = { organizationId: "opened" }
globalThis.fetch = async (path, options) => {
  if (String(path) !== "/api/auth/organization-settings/lifecycle/opened" || options?.method !== "GET") throw new Error("Wrong lifecycle request")
  return Response.json({ ...opened, canDelete: true })
}
const services: Layer.Layer<ReadOrganizationLifecycle | ReadDynamicRoleCatalogue | CreateDynamicRole | Exclude<Command.FrameworkService, Scope.Scope>> = Layer.mergeAll(
  organizationCommandsLive,
  Query.layer(),
  Layer.succeed(Renderer.Refs, { lookup: () => Effect.succeed(Option.none()) }),
  Layer.succeed(Html.Host, BrowserHost.htmlHost)
)
const readLifecycle: Effect.Effect<typeof LifecycleCapabilityResult.Type, never, ReadOrganizationLifecycle | Command.FrameworkService> = ReadOrganizationLifecycle.pipe(Effect.flatMap((read) => read(opened)))
const lifecycle = await Effect.runPromise(readLifecycle.pipe(Effect.provide(services), Effect.scoped))
if (!LifecycleCapabilityResult.is("Loaded")(lifecycle) || !lifecycle.capability.canDelete) throw new Error("Expected lifecycle capability from the grouped commands")
if (!Layer.isLayer(organizationCommandsLive)) throw new Error("Expected one Layer")
`
  },
  {
    item: "create-organization-dialog",
    roots: [
      "create-organization-dialog",
      "commands",
      "live",
      "organization-slug-check",
      "presentation",
      "logo-image"
    ],
    snippets: [
      {
        page: "create-organization-dialog",
        demos: ["createOrganizationDialogDemo"]
      }
    ],
    usage: `import { Effect, Layer, Option } from "effect"
import { Query, Renderer } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"
import { organizationViewLayer } from "./${installedRoot}/live"
import { CheckOrganizationSlug } from "./${installedRoot}/organization-slug-check"
globalThis.fetch = async (path, options) => {
  if (String(path) !== "/api/auth/organization-settings/check-slug" || options?.method !== "POST" || options.body !== JSON.stringify({ slug: "new-studio" })) throw new Error("Expected one exact slug check")
  return new Response(null, { status: 404 })
}
const fallback = await Effect.runPromise(CheckOrganizationSlug.pipe(
  Effect.flatMap((check) => check({ slug: "new-studio" })),
  Effect.provide(Layer.mergeAll(
    organizationViewLayer(),
    Query.layer(),
    Layer.succeed(Renderer.Refs, { lookup: () => Effect.succeed(Option.none()) }),
    Layer.succeed(Html.Host, BrowserHost.htmlHost)
  )),
  Effect.scoped
))
if (fallback !== "unsupported") throw new Error("Expected quiet fallback without a slug adapter")
`
  },
  {
    item: "change-organization-logo",
    roots: logoEditorRoots,
    snippets: [
      {
        page: "change-organization-logo",
        demos: ["changeOrganizationLogoDemo"]
      }
    ],
    usage: `import { Effect, Layer } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { ChangeOrganizationLogo, type ChangeOrganizationLogoProps } from "./${installedRoot}/change-organization-logo"
import { organizationProfileCommandsLayer } from "./${installedRoot}/profile-commands"
const hiddenLogo: ChangeOrganizationLogoProps = { organizationId: "opened", organizationOptions: { logo: { enabled: false, size: -1 } } }
const unexpected = () => Effect.die("A disabled logo must not read or write the profile")
await Effect.runPromise(Effect.gen(function* () {
  const play = yield* HtmlPlay.make(ChangeOrganizationLogo, hiddenLogo)
  yield* play.expect(HtmlLocator.role("status")).toBeAbsent()
  yield* play.expect(HtmlLocator.role("button", { name: "Change logo" })).toBeAbsent()
}).pipe(Effect.provide(Layer.mergeAll(
  TestHost.layer(),
  organizationProfileCommandsLayer({ read: unexpected, update: unexpected, setLogo: unexpected })
)), Effect.scoped))
`
  },
  {
    item: "organization-profile",
    roots: [...logoEditorRoots, "organization-profile"],
    snippets: [
      { page: "organization-profile", demos: ["organizationProfileDemo"] }
    ]
  },
  {
    item: "invite-member-dialog",
    roots: inviteMemberRoots,
    snippets: [inviteMemberSnippet]
  },
  {
    item: "edit-member-roles-dialog",
    roots: [...inviteMemberRoots, ...roleEditorModules],
    snippets: [roleEditorSnippet]
  },
  {
    item: "remove-member-dialog",
    roots: [...inviteMemberRoots, ...memberRemovalModules],
    snippets: [memberRemovalSnippet]
  },
  {
    item: "team-switcher",
    roots: [
      "team-switcher",
      "team-switcher-commands",
      "team-switcher-live",
      "presentation",
      "logo-image"
    ],
    snippets: [{ page: "team-switcher", demos: ["teamSwitcherDemo"] }]
  },
  {
    item: "organization-teams",
    roots: [
      "organization-teams",
      "team-catalogue-commands",
      "team-catalogue-live",
      "team-roster-commands",
      "team-roster-dialog",
      "team-roster-live",
      "team-create-commands",
      "team-create-dialog",
      "team-create-live",
      "team-rename-commands",
      "team-rename-dialog",
      "team-rename-live",
      "team-removal-commands",
      "team-removal-dialog",
      "team-removal-live",
      "team-member-add-commands",
      "team-member-add-dialog",
      "team-member-add-live",
      "team-member-remove-commands",
      "team-member-remove-live"
    ],
    snippets: [{ page: "organization-teams", demos: ["organizationTeamsDemo"] }]
  },
  {
    item: "organization-roles",
    roots: dynamicRoleModules,
    snippets: [rolesSnippet]
  },
  {
    item: "organization-members",
    roots: memberRoots,
    snippets: [membersSnippet]
  },
  {
    item: "organization-invitations",
    roots: [...memberRoots, ...invitationModules],
    snippets: [invitationsSnippet]
  },
  {
    item: "organization-people",
    roots: [...memberRoots, ...invitationModules, "organization-people"],
    snippets: [peopleSnippet]
  },
  {
    item: "organization-danger-zone",
    roots: [
      ...dialogRoots,
      "delete-organization-dialog",
      "leave-organization-dialog",
      "organization-danger-zone"
    ],
    usage: `import { Layer } from "effect"
import { OrganizationDangerZone, OrganizationLifecycleEvent, type OrganizationDangerZoneProps } from "./${installedRoot}/organization-danger-zone"
import { organizationLifecycleLayer } from "./${installedRoot}/lifecycle-live"
const props: OrganizationDangerZoneProps = { organizationId: "opened", name: "Opened Studio" }
const event = OrganizationLifecycleEvent.Completed({ organizationId: props.organizationId, action: "leave" })
if (typeof OrganizationDangerZone !== "function" || event.organizationId !== props.organizationId || !Layer.isLayer(organizationLifecycleLayer())) throw new Error("Expected standalone lifecycle commands and danger zone")
`
  },
  {
    item: "leave-organization-dialog",
    roots: [...dialogRoots, "leave-organization-dialog"],
    usage: `import { LeaveOrganizationDialog, LeaveOrganizationDialogEvent, type LeaveOrganizationDialogProps } from "./${installedRoot}/leave-organization-dialog"
const props: LeaveOrganizationDialogProps = { name: "Opened Studio" }
if (typeof LeaveOrganizationDialog !== "function" || LeaveOrganizationDialogEvent.Confirmed()._tag !== "Confirmed" || !props.name) throw new Error("Expected standalone leave confirmation")
`
  },
  {
    item: "delete-organization-dialog",
    roots: [...dialogRoots, "delete-organization-dialog"],
    usage: `import { DeleteOrganizationDialog, DeleteOrganizationDialogEvent, type DeleteOrganizationDialogProps } from "./${installedRoot}/delete-organization-dialog"
const props: DeleteOrganizationDialogProps = { name: "Opened Studio" }
if (typeof DeleteOrganizationDialog !== "function" || DeleteOrganizationDialogEvent.Dismissed()._tag !== "Dismissed" || !props.name) throw new Error("Expected standalone delete confirmation")
`
  },
  {
    item: "user-invitations",
    roots: ["recipient-commands", "recipient-live", "user-invitations"],
    usage: `import { UserInvitations } from "./${installedRoot}/user-invitations"
if (typeof UserInvitations !== "function") throw new Error("Expected standalone UserInvitations")
`
  },
  {
    item: "accept-invitation",
    roots: ["recipient-commands", "recipient-live", "accept-invitation"],
    usage: `import { Layer } from "effect"
import { AcceptInvitation, AcceptInvitationEvent, type AcceptInvitationProps } from "./${installedRoot}/accept-invitation"
import { recipientLiveLayer } from "./${installedRoot}/recipient-live"
const props: AcceptInvitationProps = { invitationId: "pending" }
const event = AcceptInvitationEvent.Rejected(props)
if (typeof AcceptInvitation !== "function" || event.invitationId !== props.invitationId || !Layer.isLayer(recipientLiveLayer())) throw new Error("Expected standalone AcceptInvitation with its recipient layer")
`
  }
] as const

const mainMounts = [
  [
    "accept-invitation",
    "accept-invitation",
    "AcceptInvitationDemo",
    'guideRoot, "pending", guideNoop'
  ],
  [
    "organization-plugin",
    "organization-switcher",
    "OrganizationSwitcherDemo",
    "guideRoot"
  ],
  [
    "organization-plugin",
    "organization-demo",
    "OrganizationDemo",
    "guidePageRoots, guidePage, guideOptions"
  ],
  [
    "organization-plugin",
    "organization-settings-demo",
    "OrganizationSettingsDemo",
    "guidePageRoots, guideOrganization, guideOptions"
  ],
  [
    "organization-profile",
    "organization-profile",
    "OrganizationProfileDemo",
    'guideRoot, "opened"'
  ],
  [
    "organization-danger-zone",
    "organization-danger-zone",
    "OrganizationDangerZoneDemo",
    "guideRoot, guideOpened, guideNoop"
  ],
  [
    "organization-people",
    "organization-people",
    "OrganizationPeopleDemo",
    'guideRoot, "opened"'
  ],
  [
    "organization-members",
    "organization-members",
    "OrganizationMembersDemo",
    'guideRoot, "opened"'
  ],
  [
    "organization-invitations",
    "organization-invitations",
    "OrganizationInvitationsDemo",
    'guideRoot, "opened"'
  ],
  [
    "organization-plugin",
    "organizations-settings-demo",
    "OrganizationsSettingsDemo",
    "{ list: guideRoot, inbox: guideSecondary }, guideOptions"
  ],
  ["organization-plugin", "organizations", "OrganizationsDemo", "guideRoot"],
  ["user-invitations", "user-invitations", "UserInvitationsDemo", "guideRoot"],
  [
    "create-organization-dialog",
    "create-organization-dialog",
    "CreateOrganizationDialogDemo",
    "guideRoot"
  ],
  [
    "invite-member-dialog",
    "invite-member-dialog",
    "InviteMemberDialogDemo",
    'guideRoot, "opened"'
  ],
  [
    "delete-organization-dialog",
    "delete-organization-dialog",
    "DeleteOrganizationDialogDemo",
    "guideRoot, guideOpened.name, guideHandlers"
  ],
  [
    "leave-organization-dialog",
    "leave-organization-dialog",
    "LeaveOrganizationDialogDemo",
    "guideRoot, guideOpened.name, guideHandlers"
  ],
  [
    "organization-plugin",
    "localized-invitation",
    "localizedInvitation",
    'guideRoot, "pending"'
  ],
  [
    "organization-teams",
    "organization-teams",
    "organizationTeamsDemo",
    'guideRoot, "opened"'
  ],
  ["team-switcher", "team-switcher", "teamSwitcherDemo", 'guideRoot, "opened"']
] as const

const roleGuideTitles = [
  "organization-access",
  "organization-role-server",
  "organization-role-client",
  "organization-role-settings",
  "organization-role-commands"
] as const

const guideFixture = `import { Layer as GuideLayer } from "effect"
const guideRoot = {} as HTMLElement
const guideSecondary = {} as HTMLElement
const guideOpened = { organizationId: "opened", name: "Opened Studio" }
const guideOrganization = { organizationId: guideOpened.organizationId, organizationName: guideOpened.name, slug: "studio" }
const guidePage = { ...guideOrganization, page: "people" } as const
const guidePageRoots = { outlet: guideRoot, dangerZone: guideSecondary }
const guideOptions = { slug: "studio", slugPrefix: "@" }
const guideNoop = () => {}
const guideHandlers = { confirm: guideNoop, dismiss: guideNoop }
`
const literalGuide = await readFile(join(docs, "index.mdx"), "utf8")
const testedSections = new Set([
  "Localization",
  "Components",
  "Multiple roles per member",
  "Dynamic organization roles",
  "Teams and policy controls"
])
const guideBlocks = new Map<string, string>()
const mainTitles = new Set<string>()
for (const [, section, body] of literalGuide.matchAll(
  /^## ([^\n]+)\n([\s\S]*?)(?=^## |(?![\s\S]))/gmu
)) {
  assert.ok(section && body !== undefined)
  const tested = testedSections.delete(section)
  for (const [, info, source] of body.matchAll(
    /^```(?:typescript|tsx|ts)\b([^\n]*)\n([\s\S]*?)\n```$/gmu
  )) {
    const name = /^ title="([\w-]+)\.ts"$/u.exec(info ?? "")?.[1]
    if (!name && !tested) continue
    assert.ok(name && source, `${section}: name every TypeScript example`)
    assert.ok(!guideBlocks.has(name), `Duplicate TypeScript example: ${name}`)
    guideBlocks.set(name, source)
    if (tested) mainTitles.add(name)
  }
}
assert.equal(testedSections.size, 0, [...testedSections].join(", "))
const adapterReference = await readFile(
  join(docs, "adapter-reference.mdx"),
  "utf8"
)
const application = /^```ts title="application\.ts"\n([\s\S]+?)\n```$/mu.exec(
  adapterReference
)?.[1]
assert.ok(application, "Missing application.ts in the adapter reference")
assert.ok(!guideBlocks.has("application"), "Duplicate application.ts")
guideBlocks.set("application", application)
assert.deepEqual(
  mainTitles,
  new Set([
    ...mainMounts.map(([, title]) => title),
    ...roleGuideTitles,
    "organization-localization",
    "organization-billing-code"
  ])
)
for (const [item] of mainMounts) {
  assert.ok(
    cases.some((test) => test.item === item),
    `Unknown consumer ${item}`
  )
}

async function writeGuideBlock(consumer: string, title: string, file: string) {
  const source = guideBlocks.get(title)
  assert.ok(source, `Missing ${title}.ts in the organization guide`)
  await writeFile(join(consumer, file), source)
}

const scratch = await mkdtemp(join(tmpdir(), "effectcn-organization-cli-"))
try {
  const fixture = join(scratch, "examples/effectcn-example")
  await mkdir(join(fixture, "scripts"), { recursive: true })
  await mkdir(join(fixture, "src"))
  await Promise.all([
    copyFile(
      join(example, "scripts/build-registry.ts"),
      join(fixture, "scripts/build-registry.ts")
    ),
    symlink(modules, join(fixture, "node_modules"), "junction"),
    copyFile(
      join(example, "src/organization-route-config.ts"),
      join(fixture, "src/organization-route-config.ts")
    ),
    cp(join(example, "src/components"), join(fixture, "src/components"), {
      recursive: true
    }),
    cp(join(example, "src/ui"), join(fixture, "src/ui"), { recursive: true }),
    cp(join(example, "src/lib"), join(fixture, "src/lib"), { recursive: true }),
    cp(
      join(example, "src/styles/registry"),
      join(fixture, "src/styles/registry"),
      { recursive: true }
    )
  ])
  const builderOutput = execFileSync("node", ["scripts/build-registry.ts"], {
    cwd: fixture,
    encoding: "utf8",
    timeout: 20_000
  })
  assert.equal(builderOutput, "")

  const requests = new Set<string>()
  const directory = join(scratch, "apps/docs/public", servedPath)
  const hostname = "127.0.0.1"
  const mirror = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? "/", `http://${hostname}`)
    // shadcn loads its base-color metadata even with CSS variables enabled.
    if (pathname === "/r/colors/neutral.json") {
      response.writeHead(200, { "Content-Type": "application/json" }).end(
        JSON.stringify({
          inlineColors: { light: {}, dark: {} },
          cssVars: {},
          inlineColorsTemplate: "",
          cssVarsTemplate: ""
        })
      )
      return
    }

    const item = /^\/r\/effectcn\/namespace\/([\w-]+\.json)$/u.exec(
      pathname
    )?.[1]
    if (!item) {
      response.writeHead(404).end()
      return
    }

    void readFile(join(directory, item)).then(
      (content) => {
        requests.add(item)
        response
          .writeHead(200, { "Content-Type": "application/json" })
          .end(content)
      },
      () => {
        response.writeHead(404).end()
      }
    )
  })
  mirror.listen(0, hostname)
  await once(mirror, "listening")

  try {
    const address = mirror.address()
    assert.ok(address && typeof address === "object")
    const origin = `http://${hostname}:${address.port}`
    const config: unknown = JSON.parse(
      await readFile(join(example, "components.json"), "utf8")
    )
    assert.ok(
      typeof config === "object" && config !== null && "registries" in config
    )
    const { registries } = config
    assert.ok(
      typeof registries === "object" &&
        registries !== null &&
        "@better-auth-ui" in registries
    )
    const namespace = registries["@better-auth-ui"]
    assert.equal(
      namespace,
      `https://better-auth-ui.com${servedPath}{name}.json`
    )
    const bin = join(scratch, "bin")
    await mkdir(bin)
    // shadcn always sends explicit versions to npm, even when already installed.
    // Use the frozen workspace packages and reject every unexpected install request.
    await writeFile(
      join(bin, "npm"),
      `#!/usr/bin/env node
const assert = require("node:assert/strict")
const { dependencies } = require(require("node:path").join(process.cwd(), "package.json"))
const [command, delimiter, ...packages] = process.argv.slice(2)
assert.equal(command, "install")
assert.equal(delimiter, "--")
assert.ok(packages.length > 0)
for (const spec of packages) {
  const separator = spec.lastIndexOf("@")
  assert.ok(separator > 0)
  const name = spec.slice(0, separator)
  const version = spec.slice(separator + 1)
  assert.equal(dependencies[name], version)
  assert.equal(require(require("node:path").join(process.cwd(), "node_modules", name, "package.json")).version, version)
}
`,
      { mode: 0o755 }
    )

    const add = async (consumer: string, items: readonly string[]) => {
      const names = items.map((item) => `@better-auth-ui/${item}`)
      const cli = await run(
        "node",
        [join(modules, "shadcn/dist/index.js"), "add", ...names, "--yes"],
        {
          cwd: consumer,
          env: {
            PATH: `${bin}${delimiter}${process.env["PATH"] ?? ""}`,
            HOME: scratch,
            TMPDIR: scratch,
            REGISTRY_URL: `${origin}/r`,
            NO_COLOR: "1"
          },
          timeout: 20_000
        }
      )
      console.log(
        `shadcn add ${names.join(" ")} --yes (exit 0)\n${cli.stderr}${cli.stdout}`.trimEnd()
      )
      for (const item of items) {
        assert.ok(
          requests.has(`${item}.json`),
          `Named add did not request ${item}.json from the mirror`
        )
      }
    }

    const checkConsumer = async (consumer: string, entry: string) => {
      const tsc = await run(join(modules, ".bin/tsc"), ["--noEmit"], {
        cwd: consumer,
        timeout: 20_000
      })
      assert.equal(tsc.stdout, "")
      assert.equal(tsc.stderr, "")
      const imported = await run("bun", ["--no-env-file", entry], {
        cwd: consumer,
        timeout: 20_000
      })
      assert.equal(imported.stdout, "")
      assert.equal(imported.stderr, "")
    }

    const checkedMainSnippets = new Set<string>()
    for (const install of cases) {
      const { item, roots } = install
      const snippets = "snippets" in install ? install.snippets : []
      requests.clear()
      const consumer = join(scratch, item)
      await mkdir(join(consumer, "src"), { recursive: true })
      await mkdir(join(consumer, "node_modules"))
      await Promise.all([
        symlink(
          dirname(fileURLToPath(import.meta.resolve("effect/package.json"))),
          join(consumer, "node_modules/effect"),
          "junction"
        ),
        symlink(
          dirname(
            dirname(fileURLToPath(import.meta.resolve("tailwind-merge")))
          ),
          join(consumer, "node_modules/tailwind-merge"),
          "junction"
        )
      ])
      await writeFile(
        join(consumer, "package.json"),
        JSON.stringify({
          name: "organization-install-consumer",
          packageManager: "npm@11.0.0",
          type: "module",
          dependencies: {
            effect: "4.2.0",
            "tailwind-merge": "3.4.0",
            ...(item === "organization-plugin"
              ? { "better-auth": "1.7.30", "@better-auth/passkey": "1.7.30" }
              : {})
          }
        })
      )
      await writeFile(
        join(consumer, "tsconfig.json"),
        JSON.stringify({
          include: ["src/**/*.ts", "usage*.ts"],
          compilerOptions: {
            strict: true,
            target: "ES2022",
            module: "Preserve",
            moduleResolution: "Bundler",
            skipLibCheck: true,
            paths: { "@/*": ["./src/*"] }
          }
        })
      )
      await writeFile(
        join(consumer, "src/index.css"),
        '@import "tailwindcss";\n'
      )
      await writeFile(
        join(consumer, "components.json"),
        JSON.stringify({
          $schema: "https://ui.shadcn.com/schema.json",
          style: "radix-nova",
          rsc: false,
          tsx: true,
          tailwind: {
            config: "",
            css: "src/index.css",
            baseColor: "neutral",
            cssVariables: true
          },
          aliases: {
            components: "@/components",
            ui: "@/components/ui",
            utils: "@/lib/utils",
            lib: "@/lib",
            hooks: "@/hooks"
          },
          registries: {
            ...registries,
            "@better-auth-ui": namespace.replace(
              "https://better-auth-ui.com",
              origin
            )
          }
        })
      )

      const name = `@better-auth-ui/${item}`
      await add(consumer, [item])
      if (roots.some((root) => root === "people-roster")) {
        assert.ok(requests.has("user-avatar.json"), `${item}: avatar request`)
        const userFiles = await readdir(join(consumer, "src/components/user"))
        assert.ok(userFiles.includes("user-avatar.ts"), `${item}: avatar file`)
      }
      const files = await readdir(join(consumer, installedRoot))
      for (const file of roots) assert.ok(files.includes(`${file}.ts`), file)
      if (item !== "organization-plugin") {
        assert.deepEqual(
          files.toSorted(),
          roots.map((file) => `${file}.ts`).toSorted()
        )
        assert.ok(!requests.has("organization-plugin.json"))
      }
      const usage = ["usage" in install ? install.usage : ""]
      const mounted = mainMounts.filter(
        ([consumerItem]) => consumerItem === item
      )
      const mainTitlesHere: string[] = []
      if (mounted.length > 0) usage.push(guideFixture)
      for (const [, title, mount, args] of mounted) {
        const file = `usage-main-${title}`
        await writeGuideBlock(consumer, title, `${file}.ts`)
        usage.push(`import { ${mount} as main_${mount} } from "./${file}"
if (!GuideLayer.isLayer(main_${mount}(${args}))) throw new Error("Expected ${title}.ts to return a mount Layer")`)
        mainTitlesHere.push(title)
      }
      if (item === "organization-plugin") {
        await mkdir(join(consumer, "node_modules/@better-auth-ui"))
        await mkdir(join(consumer, "node_modules/@better-auth"))
        for (const dependency of [
          "better-auth",
          "@better-auth/passkey",
          "@better-auth-ui/core",
          "@better-auth-ui/effect-ui",
          "@better-auth-ui/locales"
        ]) {
          await symlink(
            join(modules, dependency),
            join(consumer, "node_modules", dependency),
            "junction"
          )
        }
        await writeGuideBlock(consumer, "auth-client", "auth-client.ts")
        await writeGuideBlock(
          consumer,
          "organization-localization",
          "usage-organization-localization.ts"
        )
        usage.push(`import { AuthSettings, readOrganizationPresentation } from "@better-auth-ui/effect-ui"
import { authSettings as localizedSettings } from "./usage-organization-localization"
const presentation = await Effect.runPromise(AuthSettings.pipe(
  Effect.map(readOrganizationPresentation),
  Effect.provide(localizedSettings)
))
if (presentation.roles.member !== "Colaborador" || presentation.localization.acceptInvitationDescription !== "Como {{role}}, te invitamos a {{organization}}.") throw new Error("Expected the literal guide's localization and role overrides")`)
        const roleDir = join(consumer, "role-guide")
        await mkdir(roleDir)
        for (const title of roleGuideTitles) {
          await writeGuideBlock(roleDir, title, `${title}.ts`)
        }
        await writeFile(
          join(roleDir, "auth-client.ts"),
          `import { createAuthClient } from "better-auth/client"
import { organizationBrowser } from "./organization-role-client"
export const authClient = createAuthClient({ plugins: [organizationBrowser] })`
        )
        mainTitlesHere.push(
          ...roleGuideTitles,
          "organization-localization",
          "organization-billing-code"
        )
        await writeGuideBlock(
          consumer,
          "read-opened-organization",
          "read-opened-organization.ts"
        )
        for (const title of [
          "organization-logo-size",
          "organization-logo-resize",
          "organization-logo-extension",
          "organization-billing-code"
        ]) {
          await writeGuideBlock(consumer, title, `usage-${title}.ts`)
        }
        await writeGuideBlock(
          consumer,
          "organization-logo-callbacks",
          "usage-logo-callbacks.ts"
        )
        usage.push(`import { organizationWithBillingCode } from "./usage-organization-billing-code"
import { organizationWithLogoCallbacks } from "./usage-logo-callbacks"
const uploadLogo = (_file: File) => Promise.resolve("")
const cleanupLogo = (_previous: string) => Promise.resolve()
const callbacks = readOrganizationOptions({ plugins: [organizationWithLogoCallbacks(uploadLogo, cleanupLogo)] }).logo
if (callbacks?.upload !== uploadLogo || callbacks.delete !== cleanupLogo) throw new Error("Installed resolver lost logo callbacks")
const billingFields = readOrganizationOptions({ plugins: [organizationWithBillingCode] }).modelFields?.organization
if (billingFields?.length !== 1 || billingFields[0]?.name !== "billingCode" || billingFields[0].label !== "Billing code" || billingFields[0].defaultValue !== null) throw new Error("Expected the literal billing field descriptor")
const clearedFields = readOrganizationOptions({ plugins: [organizationPlugin({ additionalFields: billingFields, modelFields: { organization: [] } })] }).modelFields?.organization
if (clearedFields?.length !== 0) throw new Error("An explicit empty field list must replace legacy fields")
import { organizationAt128 } from "./usage-organization-logo-size"
import { organizationWithCustomLogo } from "./usage-organization-logo-resize"
import { organizationWithWebpLogo } from "./usage-organization-logo-extension"
import type { OrganizationProfileProps } from "./${installedRoot}/organization-profile"
import type { ChangeOrganizationLogoProps } from "./${installedRoot}/change-organization-logo"
const customLogoOptions = readOrganizationOptions({ plugins: [organizationWithCustomLogo] })
const customProfile = { organizationId: "opened", organizationOptions: customLogoOptions } satisfies OrganizationProfileProps
const customLogo = { organizationId: "opened", organizationOptions: customLogoOptions } satisfies ChangeOrganizationLogoProps
if (typeof customProfile.organizationOptions.logo?.resize !== "function" || customLogo.organizationOptions.logo?.resize !== organizationWithCustomLogo.logo?.resize) throw new Error("Expected the literal client resize callback in both mounts")
if (readOrganizationOptions({ plugins: [organizationAt128] }).logo?.size !== 128) throw new Error("Expected the literal guide logo size")
const webpOptions = readOrganizationOptions({ plugins: [organizationWithWebpLogo] })
const webpProfile = { organizationId: "opened", organizationOptions: webpOptions } satisfies OrganizationProfileProps
const webpLogo = { organizationId: "opened", organizationOptions: webpOptions } satisfies ChangeOrganizationLogoProps
if (webpProfile.organizationOptions.logo?.extension !== "webp" || webpLogo.organizationOptions.logo?.extension !== "webp") throw new Error("Expected the literal guide WebP option in both mounts")
organizationPlugin({ logo: { extension: "webp", resize: (file, _size, extension) => checkedExtension(file, extension) } })
const inheritedLogo = organizationPlugin({ logo: { extension: "inherit", resize: (file, _size, extension) => {
  const literal: "inherit" = extension
  if (literal !== "inherit") throw new Error("Expected inherit callback typing")
  return Promise.resolve(file)
} } })
if (readOrganizationOptions({ plugins: [inheritedLogo] }).logo?.extension !== "inherit") throw new Error("Expected installed inherit option")
const jpgPlugin = organizationPlugin({ logo: { extension: "jpg", resize: (file, _size, extension) => {
  const literal: "jpg" = extension
  if (literal !== "jpg") throw new Error("Expected JPG callback typing")
  return Promise.resolve(file)
} } })
if (readOrganizationOptions({ plugins: [jpgPlugin] }).logo?.extension !== "jpg") throw new Error("Expected installed JPG option")
function checkedExtension(file: File, extension: "webp") {
  if (extension !== "webp") throw new Error("Expected WebP callback typing")
  return Promise.resolve(file)
}
const invalid = readOrganizationOptions({ plugins: [organizationPlugin({ logo: { enabled: false, size: 257 } })] }).logo
if (invalid?.enabled !== false || invalid.size !== undefined) throw new Error("Invalid size must not enable the logo")
import { canDeleteOpenedOrganization } from "./read-opened-organization"
const checkOpened = () => Effect.runPromise(canDeleteOpenedOrganization(opened.organizationId).pipe(Effect.provide(services), Effect.scoped))
if (!(await checkOpened())) throw new Error("Expected the authorized opened organization")
globalThis.fetch = () => Promise.resolve(Response.json({ code: "NOT_FOUND" }, { status: 404 }))
if (await checkOpened()) throw new Error("Unavailable capability must not enable delete")
import { organizationServer } from "./role-guide/organization-role-server"
import { authClient as roleClient } from "./role-guide/auth-client"
import { authSettings as roleSettings } from "./role-guide/organization-role-settings"
import { createProjectReader, listRoles } from "./role-guide/organization-role-commands"
import { organizationRoles } from "./role-guide/organization-access"
if (!organizationServer.schema.organizationRole || typeof roleClient.organization.listRoles !== "function") throw new Error("Expected dynamic role storage and the client role catalogue")
if (!organizationRoles.owner.authorize({ project: ["read"], ac: ["create"] }).success) throw new Error("Expected the owner to delegate project reads")
const roleOptions = await Effect.runPromise(AuthSettings.pipe(Effect.map(readOrganizationOptions), Effect.provide(roleSettings)))
const roleRoutes = resolveOrganizationRoutes(roleOptions)
const rolePage = roleRoutes.read(roleRoutes.href("south", "roles"))
if (!roleRoutes.rolesEnabled || rolePage?.page !== "roles" || rolePage.slug !== "south" || roleOptions.dynamicAccessControl?.permissions.project?.actions.read !== "View projects") throw new Error("Expected the enabled Roles page and project labels")
globalThis.fetch = async (path, init) => {
  if (String(path) === "/api/auth/organization-settings/dynamic-roles/opened" && init?.method === "GET") return Response.json({ ...opened, roles: [] })
  if (String(path) === "/api/auth/organization-settings/dynamic-role-create/opened" && init?.method === "POST" && init.body === JSON.stringify({ role: "project-reader", permission: { project: ["read"] } })) return Response.json({ code: "FORBIDDEN" }, { status: 403 })
  throw new Error("Unexpected role command request")
}
const catalogue = await Effect.runPromise(listRoles(opened.organizationId).pipe(Effect.provide(services), Effect.scoped))
const creation = await Effect.runPromise(createProjectReader(opened.organizationId).pipe(Effect.provide(services), Effect.scoped))
if (catalogue._tag !== "Loaded" || creation._tag !== "Denied") throw new Error("Expected scoped roles and an authoritative create denial")`)
      }
      for (const guide of snippets) {
        const { page, demos } = guide
        const block = "block" in guide ? guide.block : 0
        const document = await readFile(join(docs, `${page}.mdx`), "utf8")
        const snippet = [...document.matchAll(/```ts\n([\s\S]+?)\n```/gu)][
          block
        ]?.[1]
        assert.ok(
          snippet,
          `${page}: missing TypeScript usage at block ${block}`
        )
        const moduleName =
          block === 0 ? `usage-${page}` : `usage-${page}-${block}`
        await writeFile(join(consumer, `${moduleName}.ts`), snippet)
        usage.push(`import { ${demos.join(", ")} } from "./${moduleName}"
for (const mount of [${demos.join(", ")}]) {
  if (typeof mount !== "function") throw new Error("Expected ${page} mount")
}`)
      }
      await writeFile(join(consumer, "usage.ts"), usage.join("\n"))
      await checkConsumer(consumer, "usage.ts")
      for (const title of mainTitlesHere) {
        assert.ok(!checkedMainSnippets.has(title), title)
        checkedMainSnippets.add(title)
        console.log(`${name}: compiled and exercised main guide ${title}.ts`)
      }
      console.log(
        `${name}: tsc --noEmit and public import passed; fetched ${requests.size} manifests`
      )
      if (item === "organization-plugin") {
        console.log(
          `${name}: compiled and imported literal logo size, resize, and extension guides`
        )
      }
      for (const { page } of snippets) {
        console.log(`${name}: compiled and imported literal ${page} guide`)
      }
    }
    assert.deepEqual(checkedMainSnippets, mainTitles)
    console.log(
      `Organization main guide: ${checkedMainSnippets.size} literal examples compiled and exercised`
    )

    const rootConsumer = join(scratch, "organization-plugin")
    requests.clear()
    await add(rootConsumer, [
      "auth-view",
      "organization-teams",
      "team-switcher"
    ])
    await writeGuideBlock(rootConsumer, "app-layers", "app-layers.ts")
    await writeGuideBlock(rootConsumer, "application", "application.ts")
    for (const [, title] of mainMounts) {
      await writeGuideBlock(rootConsumer, title, `usage-main-${title}.ts`)
    }
    await writeFile(
      join(rootConsumer, "usage-root-contract.ts"),
      `${guideFixture}
import type { startApplication } from "./application"
type ApplicationView = Parameters<typeof startApplication>[0]
${mainMounts.map(([, title, mount]) => `import { ${mount} } from "./usage-main-${title}"`).join("\n")}
const views: Record<string, ApplicationView> = {
${mainMounts.map(({ 2: mount, 3: args }) => `  ${mount}: (${args.includes("guideOptions") ? "guideOptions" : ""}) => ${mount}(${args})`).join(",\n")}
}
for (const [name, mount] of Object.entries(views)) {
  if (!GuideLayer.isLayer(mount(guideOptions))) throw new Error(name + " is not an application mount Layer")
}`
    )
    await checkConsumer(rootConsumer, "usage-root-contract.ts")
    console.log(
      `Organization main guide: ${mainMounts.length} demos satisfy the literal startApplication contract`
    )
  } finally {
    await new Promise<void>((resolve, reject) => {
      mirror.close((error) => {
        if (error) reject(error)
        else resolve()
      })
    })
  }
} finally {
  await rm(scratch, { recursive: true })
}
