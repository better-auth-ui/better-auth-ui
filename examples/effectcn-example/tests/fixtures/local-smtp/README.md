# Local Magic Link inbox (fixture only)

From the repository root on Linux with Node (native TypeScript support) and Python 3 with `venv`:

```sh
d=$(mktemp -d) && python3 -m venv "$d/venv" && "$d/venv/bin/python" -m pip --isolated --disable-pip-version-check --no-cache-dir install --only-binary=:all: 'aiosmtpd==1.4.6' 'atpublic==6.0.2' 'attrs==25.4.0'
"$d/venv/bin/python" -I -B examples/effectcn-example/scripts/check-local-smtp.py
export EFFECTCN_SMTP_PYTHON="$d/venv/bin/python"  # for the Node browser-test driver
```

Only dependency installation needs the network. The smoke uses Python `smtplib` to submit a quoted-printable MIME message over TCP to `aiosmtpd` on `127.0.0.1` and an OS-assigned unprivileged port. The [v1.4.6 handler contract](https://github.com/aio-libs/aiosmtpd/blob/v1.4.6/aiosmtpd/docs/handlers.rst) exposes the envelope and received MIME bytes. The fixture checks both envelope and decoded To header and reads the URL from the decoded body. Nothing is relayed or written to disk. There is no HTTP inbox, authentication or remote search. The child process communicates only through private pipes and exits on parent EOF or after five minutes. Dispose of the temp venv after the final browser run.

## Run the routed sign-in and independent provider test

Use a freshly built example bundle. From `examples/effectcn-example`, with `EFFECTCN_SMTP_PYTHON` exported as above:

```sh
CHROMIUM_PATH=/usr/bin/chromium bun --no-env-file x --no-install vitest run --config vitest.browser.config.ts tests/magic-link-smtp.browser.test.ts --maxWorkers=1
```

The HTTP test needs no UI bundle. The Chromium test must click the enabled Magic Link link on Sign In, see the addressed sent state without a session, then follow the delivered message through the callback to Account. It checks the recipient and session again after reload. Neither test enables tracing.

## In the Node browser-test driver

Import `startLocalSmtp` from `./fixtures/local-smtp/inbox.ts` relative to `tests/`; create one sink **per submission**. With the test's Chromium `page` and the example's `startExample`:

```ts
const inbox = await startLocalSmtp()
try {
  const app = await startExample({
    port: 0,
    database: "fixture",
    magicLinkOptions: { receive: inbox.receive }
  })
  try {
    // Submit the routed Magic Link form using inbox.email and await its sent state.
    // No direct call to inbox.receive: Better Auth generates the actual message.
    const delivered = await inbox.readLink(app.origin)
    await page.goto(delivered)
    // Assert the expected callback and session for inbox.email.
  } finally {
    await app.close()
  }
} finally {
  await inbox.close()
}
```

Use the direct IPv4 loopback app origin. Reading times out after five seconds and rejects foreign verification and callback origins. Disable browser traces, URL/request logging and screenshots of tokens. Do not log a navigation exception containing the URL. This smoke proves transport and safe readback, not a browser sign-in or SQLite session.
