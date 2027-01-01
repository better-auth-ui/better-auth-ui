import type {
  agentAuthPlugin,
  AgentCapabilityGrant
} from "@better-auth-ui/core/plugins/agent-auth"

function element<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  content = "",
  style = ""
) {
  const node = document.createElement(tag)
  node.textContent = content
  node.className = style
  return node
}

type Plugin = ReturnType<typeof agentAuthPlugin>

function capabilityRow(
  grant: AgentCapabilityGrant,
  copy: Plugin["localization"]
) {
  const row = element("div", "", "grid gap-1")
  const label = element("label", "", "flex items-center gap-2 font-medium")
  const input = element("input")
  input.type = "checkbox"
  input.checked = true
  label.append(input, grant.capability)
  row.append(label)
  if (grant.description) row.append(element("p", grant.description))
  if (grant.reason)
    row.append(element("p", `${copy.requestReason}: ${grant.reason}`))
  if (grant.approvalStrength !== "none")
    row.append(
      element(
        "p",
        grant.approvalStrength === "webauthn"
          ? copy.approvalWebauthn
          : copy.approvalSession
      )
    )
  if (grant.constraints) {
    const details = element("details")
    details.append(
      element("summary", copy.constraints),
      element(
        "pre",
        JSON.stringify(grant.constraints, null, 2),
        "overflow-auto text-xs"
      )
    )
    row.append(details)
  }
  return { row, input, capability: grant.capability }
}

export function mountApproval(
  root: HTMLElement,
  {
    plugin,
    readSession,
    signInPath
  }: {
    plugin: Plugin
    readSession: (
      signal: AbortSignal
    ) => Promise<{ id: string; label: string } | null>
    signInPath: string
  }
) {
  const { adapter, localization: copy } = plugin
  const controller = new AbortController()
  const { signal } = controller
  const original = window.location.href
  const active = () =>
    !signal.aborted && original === window.location.href && root.isConnected
  const dispose = () => {
    controller.abort()
    window.removeEventListener("pagehide", dispose)
    root.replaceChildren()
  }
  window.addEventListener("pagehide", dispose, { once: true })
  const url = new URL(original)
  const agentId = url.searchParams.get("agent_id")
  const approvalId = url.searchParams.get("approval_id")
  const userCode =
    url.searchParams.get("code") ?? url.searchParams.get("user_code")
  const card = element(
    "section",
    "",
    "flex max-h-[calc(100dvh-2rem)] flex-col gap-4 rounded-xl border bg-card p-6 text-card-foreground shadow-sm"
  )
  const heading = element("h1", copy.approvalTitle, "text-xl font-semibold")
  const description = element(
    "p",
    copy.approvalDescription,
    "text-sm text-muted-foreground"
  )
  const body = element("div", "", "grid min-h-0 gap-3 overflow-y-auto")
  const notice = element("p", "", "text-sm text-destructive")
  notice.setAttribute("role", "alert")
  card.append(heading, description, body, notice)
  root.replaceChildren(card)
  if (!agentId) {
    notice.textContent = copy.invalidRequest
    return dispose
  }
  const request = {
    agentId,
    ...(approvalId !== null && { approvalId }),
    ...(userCode !== null && { userCode })
  }
  const redirect = () => {
    const to = new URL(signInPath, url.origin)
    if (to.origin !== url.origin) throw new Error("Invalid sign-in route")
    to.searchParams.set("redirectTo", url.pathname + url.search)
    window.location.assign(to.href)
  }
  async function load() {
    const user = await readSession(signal)
    if (!active()) return
    if (!user) {
      redirect()
      return
    }
    const approval = await adapter.getApproval(request, signal)
    if (!active()) return
    if (approval.id !== agentId) throw new Error("Mismatched approval")
    heading.textContent = approval.name
    body.append(
      element(
        "p",
        `${approval.hostName ?? approval.hostId} · ${approval.mode === "autonomous" ? copy.autonomousAgent : copy.delegatedAgent}`
      ),
      element("p", `${copy.signedInAs} ${user.label}`),
      element("h2", copy.requestedCapabilities, "font-medium")
    )
    const rows = approval.requestedCapabilities
      .filter((grant) => grant.status === "pending")
      .map((grant) => capabilityRow(grant, copy))
    body.append(...rows.map(({ row }) => row))
    if (rows.length === 0) body.append(element("p", copy.noCapabilities))
    const footer = element("div", "", "grid grid-cols-2 gap-3")
    const deny = element(
      "button",
      copy.deny,
      "rounded-md bg-secondary p-2 disabled:opacity-50"
    )
    const allow = element(
      "button",
      copy.allow,
      "rounded-md bg-primary p-2 text-primary-foreground disabled:opacity-50"
    )
    deny.type = "button"
    allow.type = "button"
    footer.append(deny, allow)
    card.append(footer)
    let busy = false
    function refresh() {
      allow.disabled = busy || !rows.some(({ input }) => input.checked)
      deny.disabled = busy
      for (const { input } of rows) input.disabled = busy
    }
    for (const { input } of rows) input.addEventListener("change", refresh)
    refresh()
    async function decide(action: "allow" | "deny") {
      if (busy || !active()) return
      const capabilities = rows
        .filter(({ input }) => input.checked)
        .map(({ capability }) => capability)
      if (action === "allow" && capabilities.length === 0) return
      busy = true
      refresh()
      notice.textContent = ""
      try {
        const current = await readSession(signal)
        if (!active()) return
        if (!current) {
          redirect()
          return
        }
        if (current.id !== user?.id) {
          footer.remove()
          body.replaceChildren()
          notice.textContent = copy.approvalError
          return
        }
        if (action === "allow")
          await adapter.approve({ ...request, capabilities })
        else await adapter.deny(request)
        if (!active()) return
        heading.textContent =
          action === "allow" ? copy.approvedTitle : copy.deniedTitle
        description.textContent =
          action === "allow" ? copy.approvedDescription : copy.deniedDescription
        body.remove()
        footer.remove()
      } catch {
        if (active()) {
          notice.textContent = copy.approvalError
          busy = false
          refresh()
        }
      }
    }
    allow.addEventListener("click", () => void decide("allow"))
    deny.addEventListener("click", () => void decide("deny"))
  }
  void load().catch(() => {
    if (active()) notice.textContent = copy.approvalError
  })
  return dispose
}
