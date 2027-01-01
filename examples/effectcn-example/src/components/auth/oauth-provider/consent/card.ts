import {
  getOAuthAuthorizationDestination,
  oauthProviderLocalization,
  resolveOAuthScopeMetadata,
  sanitizeOAuthClientUrl
} from "@better-auth-ui/core/plugins/oauth-provider"
import {
  follow,
  verify,
  type OAuthAccount,
  type OAuthRequestOptions,
  type OAuthResult
} from "./contract"

function node<T extends keyof HTMLElementTagNameMap>(
  tag: T,
  label = "",
  classes = ""
) {
  const n = document.createElement(tag)
  n.textContent = label
  n.className = classes
  return n
}
const muted = "text-sm text-muted-foreground"
const heading = "wrap-break-word text-xl font-semibold"
const action =
  "h-11 rounded-lg bg-primary px-4 font-medium text-primary-foreground disabled:opacity-50"

function avatar(label: string, url: string | null | undefined, size: string) {
  const frame = node(
    "span",
    label.slice(0, 1),
    `${size} inline-grid shrink-0 place-items-center overflow-hidden rounded-full bg-muted font-medium`
  )
  const safe = sanitizeOAuthClientUrl(url)
  // The mounted view may use a host-proxied logo, but never contacts a client-supplied image origin.
  if (safe && new URL(safe).origin === location.origin) {
    const image = node("img", "", "size-full object-cover")
    image.alt = label
    image.referrerPolicy = "no-referrer"
    image.src = safe
    image.addEventListener(
      "error",
      () => {
        frame.replaceChildren(label.slice(0, 1))
      },
      { once: true }
    )
    frame.replaceChildren(image)
  }
  return frame
}

export function mountRequest(
  root: HTMLElement,
  options: OAuthRequestOptions,
  view: "consent" | "accounts" | "created",
  signal: AbortSignal
) {
  const copy = { ...oauthProviderLocalization, ...options.localization }
  const { provider, oauthQuery } = options
  const initialHref = location.href
  const card = node(
    "section",
    "",
    "mx-auto flex max-h-[calc(100dvh-2rem)] w-full max-w-lg flex-col overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm"
  )
  const active = () =>
    !signal.aborted &&
    card.isConnected &&
    card.parentElement === root &&
    location.href === initialHref &&
    options.oauthQuery === oauthQuery
  function requireActive() {
    if (!active()) throw new Error("Request is no longer active")
  }
  const body = node("div", "", "min-h-0 overflow-y-auto overscroll-contain")
  const header = node(
    "header",
    "",
    "grid justify-items-center gap-3 p-6 text-center"
  )
  const title = node("h2", copy.application, heading)
  const description = node("p", copy.authorizationRequest, muted)
  const notice = node("p", "", "px-4 text-sm text-destructive")
  notice.setAttribute("role", "alert")
  const footer = node(
    "footer",
    "",
    "grid shrink-0 grid-cols-2 gap-3 p-4 sm:p-6"
  )
  const content = node("div", "", "grid gap-4 px-4 pb-6 sm:px-6")
  header.append(title, description)
  body.append(header, content)
  card.append(body, notice)
  root.replaceChildren(card)
  const buttons: HTMLButtonElement[] = []
  let busy = false
  let confirmed = false
  let clientName = copy.application
  const clientText = (template: string) =>
    template.replace("{{client}}", () => clientName)

  function bind(
    button: HTMLButtonElement,
    submit: () => Promise<OAuthResult | undefined>
  ) {
    buttons.push(button)
    button.type = "button"
    async function respond() {
      if (busy || confirmed || !active()) return
      busy = true
      if (view === "created") button.hidden = true
      buttons.forEach((b) => {
        b.disabled = true
      })
      button.setAttribute("aria-busy", "true")
      notice.textContent = ""
      try {
        const result = await submit()
        if (!result) return
        confirmed = true
        if (active()) follow(result, options.host)
      } catch {
        if (active())
          notice.textContent =
            view === "created"
              ? clientText(copy.continueFailed)
              : copy.invalidRequestDescription
      } finally {
        busy = false
        button.removeAttribute("aria-busy")
        buttons.forEach((b) => {
          b.disabled = confirmed
        })
        if (view === "created") button.hidden = confirmed
      }
    }
    button.addEventListener("click", () => {
      void respond()
    })
    return respond
  }

  function showCreatedAccount() {
    title.textContent = copy.accountCreated
    description.textContent = clientText(copy.continuing)
    card.classList.replace("max-w-lg", "max-w-sm")
    const retry = node("button", copy.tryAgain, action)
    content.append(retry)
    const submit = bind(retry, async () => {
      const session = await provider.session(signal)
      if (!session || !active()) throw new Error("Request is no longer active")
      const { client } = await verify(options, signal)
      if (!active()) throw new Error("Request is no longer active")
      clientName = client.client_name || copy.application
      description.textContent = clientText(copy.continuing)
      return provider.continue(
        { created: true, oauth_query: oauthQuery },
        signal
      )
    })
    void submit()
  }

  async function load() {
    if (view === "created") {
      showCreatedAccount()
      return
    }
    const chooser = view === "accounts"
    title.textContent = chooser ? copy.selectAccount : copy.application
    description.textContent = chooser
      ? clientText(copy.selectAccountDescription)
      : copy.authorizationRequest
    const skeleton = node("div", "", "h-16 animate-pulse rounded-lg bg-muted")
    skeleton.setAttribute("aria-busy", "true")
    content.append(skeleton)
    const session = await provider.session(signal)
    if (!session || !active()) throw new Error("Request is no longer active")
    const { client, request } = await verify(options, signal)
    if (!active()) return
    clientName = client.client_name || copy.application
    const avatars = node("div", "", "flex items-center justify-center gap-5")
    avatars.append(avatar(clientName, client.logo_uri, "size-16"))
    header.prepend(avatars)
    content.replaceChildren()
    if (chooser) {
      await showAccounts(session, { avatars, skeleton })
    } else {
      showConsent(session, { avatars, client, request })
    }
  }

  async function showAccounts(
    session: OAuthAccount,
    { avatars, skeleton }: { avatars: HTMLElement; skeleton: HTMLElement }
  ) {
    avatars.after(node("p", clientName, "wrap-break-word font-medium"))
    description.textContent = clientText(copy.selectAccountDescription)
    content.append(skeleton)
    const accounts = await provider.accounts(signal)
    if (!active()) return
    content.replaceChildren()
    if (accounts.length === 0) {
      content.append(
        node("p", copy.noAccounts, "text-center font-semibold"),
        node(
          "p",
          clientText(copy.noAccountsDescription),
          `${muted} text-center`
        )
      )
      return
    }
    const list = node(
      "ul",
      "",
      "divide-y divide-border overflow-hidden rounded-lg bg-muted/50"
    )
    const currentBadge = node(
      "span",
      copy.currentAccount,
      "rounded-full bg-secondary px-2 text-xs"
    )
    for (const account of accounts) {
      const selectedId = account.id
      const item = node("li")
      const button = node(
        "button",
        "",
        "flex min-h-20 w-full items-center gap-3 p-4 text-left hover:bg-muted disabled:opacity-50"
      )
      const label = account.name || account.email
      button.setAttribute(
        "aria-label",
        `${copy.continue}: ${label} (${account.email})`
      )
      const text = node("span", "", "grid min-w-0 flex-1 gap-0.5")
      text.append(node("span", label, "wrap-break-word font-medium"))
      if (account.name)
        text.append(node("span", account.email, `${muted} break-all`))
      button.append(avatar(label, account.image, "size-10"), text)
      if (account.id === session.id) button.append(currentBadge)
      button.append(node("span", "›"))
      bind(button, async () => {
        const current = await provider.session(signal)
        requireActive()
        if (!current?.id || !selectedId) throw new Error("Session unavailable")
        if (current.id !== selectedId) {
          await provider.activate(selectedId, signal)
          requireActive()
          const activated = await provider.session(signal)
          requireActive()
          if (activated?.id !== selectedId)
            throw new Error("Session unavailable")
        }
        button.append(currentBadge)
        return provider.continue(
          { selected: true, oauth_query: oauthQuery },
          signal
        )
      })
      item.append(button)
      list.append(item)
    }
    content.append(list)
  }

  function showConsent(
    session: OAuthAccount,
    {
      avatars,
      client,
      request
    }: Awaited<ReturnType<typeof verify>> & { avatars: HTMLElement }
  ) {
    const displayedId = session.id
    const userLabel = session.name || session.email
    avatars.append(
      node("span", "···", muted),
      avatar(userLabel, session.image, "size-16")
    )
    title.textContent = clientName
    header.append(
      node("p", `${copy.signedInAs} ${userLabel}`, `${muted} break-all`)
    )
    body.tabIndex = 0
    body.setAttribute("role", "region")
    body.setAttribute("aria-label", clientText(copy.authorize))
    const panel = node("div", "", "grid gap-5 rounded-lg bg-muted/50 p-5")
    panel.append(
      node("p", clientText(copy.requestedPermissions), "text-sm font-medium")
    )
    const scopes = node("ul", "", "grid gap-3")
    for (const scope of request.scopes) {
      const metadata = resolveOAuthScopeMetadata(options.scopeMetadata, scope, {
        ...(request.clientId && { clientId: request.clientId }),
        requestedScopes: request.scopes
      })
      const li = node("li", "", "flex gap-3")
      const details = node("div", "", "grid min-w-0 gap-1")
      details.append(node("p", metadata.label, "wrap-break-word"))
      if (metadata.description)
        details.append(node("p", metadata.description, muted))
      li.append(node("span", "✓"), details)
      scopes.append(li)
    }
    panel.append(scopes, node("hr"))
    const destination = getOAuthAuthorizationDestination(oauthQuery)
    if (destination) {
      const redirect = node("p", copy.redirectTo, muted)
      redirect.append(
        node("strong", destination, "block break-all text-foreground")
      )
      panel.append(redirect)
    }
    const links = node("div", "", "flex flex-wrap gap-4")
    for (const [label, url] of [
      [copy.privacyPolicy, client.policy_uri],
      [copy.termsOfService, client.tos_uri]
    ] as const) {
      const safe = sanitizeOAuthClientUrl(url)
      if (safe) {
        const link = node("a", label, "text-primary underline")
        link.href = safe
        link.target = "_blank"
        link.rel = "noreferrer"
        links.append(link)
      }
    }
    panel.append(links, node("p", copy.applicationInformation, muted))
    content.append(panel)
    for (const accept of [false, true]) {
      const button = node(
        "button",
        accept ? copy.allow : copy.cancel,
        accept
          ? action
          : "h-11 rounded-lg bg-secondary font-medium disabled:opacity-50"
      )
      bind(button, async () => {
        const current = await provider.session(signal)
        requireActive()
        if (!displayedId || current?.id !== displayedId) {
          // Discard this decision. The new card verifies and displays the current session before accepting another click.
          mountRequest(root, options, view, signal)
          return undefined
        }
        return provider.consent({ accept, oauth_query: oauthQuery }, signal)
      })
      footer.append(button)
    }
    card.append(footer)
  }
  void load().catch(() => {
    if (!active()) return
    card.className =
      "mx-auto w-full max-w-md rounded-xl border bg-card p-6 shadow-sm"
    card.replaceChildren(
      node("h2", copy.invalidRequest, heading),
      node("p", copy.invalidRequestDescription, muted)
    )
  })
}
