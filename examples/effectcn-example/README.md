# EffectCN Example

Run `bun nx run effectcn-example:dev` and open the [example home](http://127.0.0.1:3100/). The account menus in the header and center offer Sign In, Sign Up in fixture mode, and System, Light, and Dark theme controls. The two controls share the same local preference. The home does not redirect signed-out visitors; [Sign In](http://127.0.0.1:3100/auth/sign-in) remains directly available.

To try all four Security plugin cards, run `bun --no-env-file server/run.ts --dev --webauthn-localhost` from this directory with the disposable fixture and open [Security on localhost](http://localhost:3100/settings/security). Use the same hostname to sign up and sign in: WebAuthn uses `localhost` as its relying party, not `127.0.0.1`. Pass `--port 3200` to use a different port; open the printed Sign In URL. Omit `--dev` to serve the built example. Two-factor enrollment and account deletion are available only for disposable accounts you create, not the seeded preview owner.

The Bun launcher starts a fresh in-memory SQLite database and seeds the synthetic account from `server/example.ts`. Restarting drops it. No Neon or provider is contacted.

## Try device authorization locally

Run `bun --no-env-file server/run.ts --dev --device-authorization` with the disposable SQLite fixture. Open `/auth/device` on the printed origin. A local device client can request a code from `/api/auth/device/code` with the client ID `effectcn-local`. Sign in, enter the user code and approve or deny the request. Approving a request lets the client obtain a session; revoke that session from Security. The device route is disabled without the flag.

## Try organization membership locally

From this example directory, start `bun --no-env-file server/run.ts --dev --organizations` with the disposable SQLite fixture. Sign in, then open [Organizations](http://127.0.0.1:3100/settings/organizations). Create an organization from the empty state and open its **Manage** link. The destination is `/organization/@<slug>/settings`. Opening that page checks membership. In the routed header, selecting a different organization opens its settings without changing the session’s active organization. Membership does not grant access to other organizations.

On **Organization profile**, members with update permission can save the name and slug or use **Change logo** to upload or remove an image. Changing the slug updates the page address. To check which organization is being edited, open a different membership with **Manage**. The header and profile follow the opened route; edits do not switch the session’s active organization. The fixture stores a square PNG up to 256 pixels locally, without an external image service.

Omit `--dev` to use the built example. The optional `--webauthn-localhost` flag can be combined with `--organizations`; use the same hostname for sign-in and all subsequent navigation. On **People**, an authorized member can create a pending invitation. The verified recipient can accept or decline from Organizations settings or `/auth/accept-invitation?invitationId=<id>`. Opening the link does not accept it, and the fixture does not send email. Role editing, teams, and organization deletion are not enabled.

## Fixture sign-in

The disposable fixture shows **Username** with the placeholder **Username or email**. Enter `fixture.account` or the fixture email to sign in to the same seeded account. The form trims the identifier and uses email sign-in for values containing `@`; malformed emails do not fall back to username sign-in. Registry-installed `SignIn` and `Auth` keep their email-only defaults.

After signing in, open `/` or reload it: the header shows the account avatar and the center shows the account name and email. Both menus offer Settings and Sign Out. A guest still sees Account with Sign In and Sign Up. This works in both the Vite dev server and the built SQLite example.

### Local Magic Link sign-in

On the ordinary SQLite site, select **Continue with Magic Link** from Sign In and enter `magic-link@example.test`. This synthetic mailbox is the only recipient. No SMTP service or Python setup is needed to start the site or use password sign-in. To deliver a link, configure [the private loopback SMTP fixture and `EFFECTCN_SMTP_PYTHON`](tests/fixtures/local-smtp/README.md) before starting the launcher.

A successful submission opens the sent screen, not a session. The launcher reads the delivered MIME over a private pipe, closes the one-message SMTP sink and keeps only the latest unread link in memory. Only the code that launched the site can consume it with `site.localMagicLink.takeLink()`; there is no web inbox, terminal link or external relay. Do not enable request logging, browser tracing or recording when following the link. Neon uses SMTP instead of the fixture inbox.

To exercise the whole flow locally, run these commands from this directory after configuring the interpreter above. The test starts the ordinary built site on an OS-assigned port, submits the form in Chromium, opens the privately delivered link in that browser and checks the verified account and session after reload.

```sh
bun --no-env-file x --no-install vite build --configLoader runner
CHROMIUM_PATH=/usr/bin/chromium bun --no-env-file x --no-install vitest run --config vitest.browser.config.ts tests/magic-link-site.browser.test.ts --maxWorkers=1 --configLoader runner
```

## Fixture registration

Open [Sign Up](http://127.0.0.1:3100/auth/sign-up) in the disposable fixture.
The form submits a name, email, username, and password to
`POST /api/auth/sign-up/email` and opens Account only after confirming the session. Better Auth validates the username and
password and starts a session for the new account immediately. The email
remains unverified; the fixture does not send verification mail. Use only
synthetic values. Restarting discards these fixture accounts. Neon signups persist in the approved database.

Sign Up is a standalone registry item that installs the Nova theme, Card,
Field, Input (including InputGroup), Button, and their shared class helper.
The registry declares `@better-auth-ui/effect-ui`, Core and Effect as npm
dependencies. Until the first SDK release, use the workspace example or
override the SDK dependency with a locally built tarball.

Generate the local registry from this directory, then run shadcn in a disposable
consumer, pointing it at the generated `sign-up.json` by absolute path. The
install includes shared targets, so review those before using `--overwrite` in
an existing app.

```bash
node scripts/build-registry.ts --local "$PWD/.test-output/registry"
```

## Fixture email verification

Sign in to the disposable SQLite fixture and open **Verify email** from Account.
Request a code explicitly, then enter the six digits. Successful confirmation
returns to Account with the same session. An acknowledgement does not mean a
code was delivered: the fixture has no mail transport.

The standalone `verify-email-otp.json` registry item installs the view, Nova
theme, Card, Input, Button, and shared class helper. Generate the local registry
as above and add the item through shadcn. The view emits `Verified` without a
payload; the consuming application owns navigation.

The disposable SQLite fixture exposes `POST /api/auth/email-otp/send-verification-otp`
and `POST /api/auth/email-otp/verify-email`. Both require a current session and
its own account address. Send and resend use only the `email-verification`
purpose. The responses acknowledge the request, never delivery, and confirmation
marks the address verified without starting another session. Signup still does
not send anything or require verification.

By default the fixture does not deliver mail. Disposable fixture tests can opt
into a private, in-process capture callback; there is no capture URL or log.
The private capture callback is absent in Neon mode. This flow does not
support passwordless sign-in, password recovery, or email changes.

Link verification is a separate, test-only path. It requires a direct SQLite
`startExample` instance with no `publicOrigin` override and an explicit private
`captureVerificationLink` callback. The ordinary dev server and Neon do not
expose it. In a direct opt-in instance, an unverified, signed-in account can
open **Verify email by link** from Account. The fixed `/auth/verify-email-link`
page reads fresh server status and sends only when **Send Link** is activated.
There is no mail transport, capture endpoint, or implicit send. The captured
`GET /api/auth/verify-email`
link expires after five minutes, is superseded by a resend from the same
session, and works only in the initiating, still-signed-in session. Better Auth
validates the link and verifies the address without replacing the session or
redirecting. Return manually to `/auth/verify-email-link` for verified status.
The test must keep the captured URL private; the HTTP acknowledgement contains
no delivery data.

The link fixture test refuses to start if `DEBUG`, `DEBUG_FILE`, `PWDEBUG`,
`PWDEBUGIMPL`, `NODE_DEBUG`, or `NODE_DEBUG_NATIVE` is nonempty. It also checks
Playwright's lowercase `npm_config_` and `npm_package_config_` aliases for
`PWDEBUG` and `PWDEBUGIMPL`. This guard does not change the environment or
affect other tests. Run this Vitest file with its standalone Playwright request
contexts, without attaching a debugger or enabling tracing, HAR, or recording
through external instrumentation.

## Registry source and installation

Edit Auth components in `src/components/` and Nova styles in
`src/styles/registry/`. Reinstall the six upstream primitives in this example
with the configured EffectCN namespace:

```bash
bun --no-env-file x shadcn@4.23.1 add @effectcn/button @effectcn/field @effectcn/input @effectcn/checkbox @effectcn/separator @effectcn/toast --yes --overwrite
```

After reinstalling from upstream, [update any standalone UI imports in the installed primitives](../../apps/docs/content/docs/effectcn/index.mdx#update-imports-in-the-installed-primitives). This example and the SDK share `effect@4.2.0`; do not install separate UI or Kit packages.

The CLI installs the primitives in `src/ui/`, including Input's generic
InputGroup, and supplies `src/lib/cn.ts` and a separate EffectCN stylesheet.
The active `src/styles.css` still applies the Nova tokens and palette;
`data-mode` controls light and dark independently of the palette. Card, Auth
and the toast provider adapters remain app-owned. Both existing registry
namespaces still install the same public items with relative imports and the
original destinations, without requiring EffectCN aliases in the consumer.

Generate a local registry from this directory. Install into a separate
consumer that supplies the private Effect UI SDK. Sign Out is standalone;
it does not change what Auth installs.

```bash
node scripts/build-registry.ts --local "$PWD/.test-output/registry"
bun --no-env-file x --no-install shadcn add "$PWD/.test-output/registry/sign-out.json" --cwd /absolute/path/to/consumer --yes
```

`bun run registry:install` is still available as an explicit in-place reinstall
of Auth and its dependencies in this example. It is not needed for development
or for testing a clean install.

In the fixture, follow the **Sign Out** link from Account. Opening or reloading the page does not revoke the session. Activate the **Sign Out** button to mount the component, show the Nova spinner, and ask Better Auth to sign out via POST. Only confirmed success returns to Sign In; an unconfirmed result stays on the page with an alert and does not retry automatically. Unlike the Radix example, this route requires explicit activation and is available only in the disposable fixture.

Auth Redirect is also standalone. With the same local registry build, install
it into the separate consumer:

```bash
bun --no-env-file x --no-install shadcn add "$PWD/.test-output/registry/auth-redirect.json" --cwd /absolute/path/to/consumer --yes
```

Open [the fixture continuation](http://127.0.0.1:3100/auth/redirect?next=%2Fsettings%2Faccount%3Ftab%3Dprofile%23details).
It checks the session once. If signed out, sign in with the synthetic account
to return to the continuation before opening Account. The example only accepts
the same-origin Account path in `next`, with its query and fragment preserved;
other values fall back to Account. If the session check is unavailable, the
page shows an alert and does not navigate. Only fixture-served HTML enables
Sign In to resume a continuation. Without that marker, or without a valid
return, Sign In opens Account directly.

### Opt-in EffectCN registry

The local opt-in generates four items: `sign-in`, `auth-view`, `toaster`,
and `error-toaster`. Auth installs only Sign In; the toast items are optional.
These items keep the original imports and resolve primitives through the
consumer's `@effectcn` registry. Use the local artifacts for this workflow.

To generate the opt-in graph for a disposable consumer, use a fresh absolute
output directory. This mode also generates unchanged Nova and Card items so
local dependencies can resolve without a hosted Better Auth registry:

```bash
node scripts/build-registry.ts --local /absolute/path/to/registry --effectcn
```

[Configure the consumer's registry, imports, and Tailwind entry](../../apps/docs/content/docs/effectcn/index.mdx#local-opt-in-with-effectcn).
With access to the Effect UI SDK, run this from the consumer:

```bash
bun --no-env-file x shadcn@4.23.1 add /absolute/path/to/registry/auth-view.json --yes
```

[Update standalone UI imports in the installed primitives](../../apps/docs/content/docs/effectcn/index.mdx#update-imports-in-the-installed-primitives) before mounting Auth. Plain `--local` and the existing Auth install use the standard registry, which already uses the Effect 4.2.0 imports.

### Standalone toast notifications

Build the legacy local registry with plain `--local`, then install the optional auth toast adapter in the consumer:

```bash
bun --no-env-file x --no-install shadcn add /absolute/path/to/registry/error-toaster.json --yes
```

The adapter installs the `Toaster` provider, the EffectCN toast visual, its
`cn` dependency, and the Nova CSS. For non-auth notifications, install
`toaster.json` instead. Mount one `Toaster` at the application root. If using
`ErrorToaster`, mount it inside that root with a localized `signUpRejected`
message. It reacts only to the payload-free `SignUpRejected` UI signal; it does
not subscribe to your auth client. Installing these items does not change what
Auth installs or move any inline validation messages.

### Verify Email Link

Build the legacy local registry with plain `--local`. In a consumer that supplies the private
`@better-auth-ui/effect-ui` SDK and shadcn 4.19.0, install the standalone view
with:

```bash
bun --no-env-file x --no-install shadcn add /absolute/path/to/registry/verify-email-link.json --yes
```

Mount `VerifyEmailLink` with a consumer-read `status` (`unverified`, `verified`,
or `unavailable`) and provide the SDK's `SendVerificationEmail` service. The
view only sends on explicit activation; acknowledgement does not establish
delivery or verification. The consumer owns subsequent status reads and any
navigation. This install does not provide a route, mail transport, or link
completion.

### Password recovery OTP fixture

Recovery is available only to a direct, disposable SQLite server explicitly
started in process with `capturePasswordRecoveryOtp`. Normal startup, Vite,
and Neon do not expose the fixture capture mechanism. The callback stays in process; no mail
or capture endpoint is configured.

The request gives the same acknowledgement for an eligible, unknown, or
passwordless address, without claiming email delivery. Recovery rejects
requests carrying this fixture's auth cookies, even stale ones. A successful
reset updates an existing password account, verifies its email, and revokes
its previous sessions without issuing one. A consumed code cannot authorize
another reset. These routes accept at most 4 KiB of JSON and allow 2 seconds to
read the body. Oversize and timed-out reads return generic 413 and 408 responses,
respectively, before using the shared verification queue.

In an opted-in direct fixture, open bare `/auth/sign-in` while signed out and
follow **Forgot Password?** to `/auth/password-recovery-otp`. Opening either
page does not send a code. Request a code explicitly, then use the privately
captured code with a synthetic new password. A rejected reset stays on the
form; only confirmed success returns to bare Sign In. The recovery page does
not accept return targets, queries, or fragments. The Sign In link remains
inert outside the admitted fixture page.

From the repository root, build the example and run the separate HTTP and
real Chromium proofs without Playwright debugging, tracing, or recording:

```bash
bun nx run effectcn-example:build
bun nx run effectcn-example:test:browser -- tests/password-recovery.fixture.browser.test.ts tests/password-recovery-otp.browser.test.ts
```

### Private password recovery link request fixture

For synthetic tests only, start a direct loopback SQLite `startExample`
instance with an explicit `capturePasswordRecoveryLink` callback and no
`publicOrigin`. This enables only `POST /api/auth/request-password-reset`.
The request must be signed out and same-origin, with JSON `email` and
`redirectTo` fields and the fixed `redirectTo` value `/auth/reset-password`.
After a confirmed provider acknowledgement, eligible, missing, and passwordless
addresses receive the same public `200 {"status":true}` response, even if a
validated private capture attempt fails. Only eligible requests with valid
link metadata invoke the private, in-process callback, at most once; keep its
URL out of logs, traces, and test artifacts. This equivalence applies only to
the response, not its timing or whether the request always settles. The
acknowledgement does not confirm delivery, and the fixture sends no mail.

The provider callback and reset page stay unmounted. Default startup, Vite, and
Neon do not expose the fixture-only request or confirmation route. Issuance capture does not
enable confirmation.

Synthetic tests can separately opt into `enablePasswordRecoveryLinkCompletion`
on a direct loopback SQLite `startExample` instance without `publicOrigin`.
This enables only `POST /api/auth/reset-password`, not link issuance. A successful
signed-out confirmation changes an existing password and revokes that account's
prior sessions without signing in or changing email verification. An unconfirmed
response does not prove nothing changed. Keep all recovery inputs in process and
out of logs and artifacts. These options are independent of OTP recovery and
email ownership verification.

### Install the standalone recovery view

Generate the local registry from this directory as above, then add the view to
a consumer that supplies the private Effect UI SDK:

```bash
bun --no-env-file x --no-install shadcn add /absolute/path/to/registry/password-recovery-otp.json --yes
```

Mount `PasswordRecoveryOtp` with the `RequestPasswordResetOtp` and
`ResetPasswordOtp` Layers. The email, code and new password stay in the form
until submission. The view does not store the address for another page, send
on mount, or start a session. It emits `PasswordReset` with no payload only on
confirmed success. The app owns navigation and can supply a trusted
`signInHref`; the view does not activate the fixture or mount a route.

## Inspect the synthetic example

The normal `dev` command displays Effect UI DevTools when using the disposable fixture. It is also available explicitly via `bun nx run effectcn-example:dev:inspect`. To start fixture development without the inspector, run `bun --no-env-file server/run.ts --dev --no-inspect` from this directory. The loopback MCP endpoint is `http://127.0.0.1:4781/mcp`. Dispatch is disabled; the inspector refuses Neon mode. Run `CHROMIUM_PATH=/usr/bin/chromium node scripts/check-inspector.ts` from this directory to check the transition without printing Model payloads. Skip `CHROMIUM_PATH` to use Playwright's installed Chromium.

## Use an explicitly approved Neon database

Have the database owner verify the actual Neon project, branch and endpoint IDs in the Neon console. A non-production-looking name is not sufficient. Confirm a dedicated synthetic credential account and permission to write its sessions. Do not connect or migrate until the owner has approved the destination.

| Example | Private local file | Variables |
| --- | --- | --- |
| shadcn React | `.dev.vars` in `examples/start-shadcn-example` | `DATABASE_URL`, `BETTER_AUTH_SECRET`. Cloudflare/Vite declares only their names in local serve; it resolves values as Worker secrets. |
| EffectCN | `neon.local.env` in this directory | `AUTH_DATABASE=neon`, `DATABASE_URL`, `BETTER_AUTH_SECRET`, `NEON_APPROVED_HOST`, `NEON_APPROVED_DATABASE`. Bun loads the explicit file, not Vite. |

Use distinct session secrets and fresh browser contexts for the two examples. Neither file nor its values belongs in commits or reports. Before starting React, the owner must confirm the URL in its private config matches the approved destination. For EffectCN use `bun --env-file=neon.local.env server/run.ts --dev`. It checks the exact approved host and database before connecting, then reads only schema metadata and lists any missing columns. It never migrates or seeds Neon. After startup, Better Auth requests can write to the approved database, including signups and sessions. Use only disposable test identities and an approved mail sink.

The Neon launcher uses Drizzle's plural PostgreSQL tables. It enables email/password, multi-session, two-factor authentication, email OTP, passkeys, usernames, personal and organization API keys, organizations with teams, and magic links. The schema check includes team tables and two-factor lockout columns. If a required column is missing, stop and confirm the schema with the database owner. Do not assume that the checked-in shadcn schema matches a deployed database.

Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` and `MAIL_FROM` as appropriate for your mail sink. SMTP defaults to `127.0.0.1:1025`. Set both `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` to register GitHub on the server. The SQLite inspector, disposable accounts and private delivery callbacks are not available in Neon mode.

To check the launcher without a Neon connection, run `bun --no-env-file run build` and then `bun --no-env-file run vitest run tests/neon.test.ts tests/launcher-auth.test.ts` from this directory. The tests replace the database adapter and mail transport.

## Verify

```bash
bun nx run effectcn-example:build
bun nx run effectcn-example:test
bun nx run effectcn-example:test:browser
bun nx run effectcn-example:storybook
```

The normal `test` target checks that registry JSON can be built from `src/`
alone and that its contents and install graph match the sources. For that
check alone, use `bun nx run effectcn-example:test:registry`. To verify a
real pinned shadcn install in a temporary consumer, run `bun nx run @better-auth-ui/effect-ui:build` from the repository root,
then run `bash examples/effectcn-example/scripts/check-registry.sh` from
the repository root. Pass `--auth` to test Auth instead of standalone Sign In.
The check confirms the installed copies match `src/` and remain editable
without changing the installed SDK.

Storybook uses a synthetic response Layer and doesn't access the example's auth handler or DevTools. Put shared views in the same sidebar group and order as shadcn; keep EffectCN-only auth states under **Components → Component states**. Preserve published story IDs when moving an entry so existing Docs embeds and bookmarks still work. Run `bun run test:storybook-navigation` from this example to compare both freshly indexed catalogs.
