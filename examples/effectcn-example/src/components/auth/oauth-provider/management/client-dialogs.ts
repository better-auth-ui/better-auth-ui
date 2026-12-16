import {
  defaultAuthLocale,
  validateAbsoluteUrlList,
  validateStringLength
} from "@better-auth-ui/core"
import type {
  ManagedOAuthClient,
  OAuthClientManager,
  OAuthClientOwner,
  OAuthProviderLocalization
} from "@better-auth-ui/core/plugins/oauth-provider"
import { inputVariants } from "#ui/input"
import { applicationTypeField } from "./application-type"
import { buttonVariants } from "#ui/button"
import { element, footerButtonClass, openDialog } from "./dialog"

export type OAuthClientsHost = {
  manager: OAuthClientManager
  owner: OAuthClientOwner
  copy: (value: string) => Promise<void>
  localization?: Partial<OAuthProviderLocalization>
  fieldRequired?: string
  copyToClipboard?: string
  copiedToClipboard?: string
}
export type ClientContext = {
  host: OAuthClientsHost
  l: OAuthProviderLocalization
  trigger: HTMLButtonElement
  signal: AbortSignal
  changed: () => void
}
const inputStyle = inputVariants({
  class:
    "h-8 rounded-lg bg-transparent px-2.5 py-1 text-base shadow-none focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
})
function labelControl(parent: HTMLElement, text: string, control: HTMLElement) {
  const label = element("label", "grid gap-2 text-sm leading-snug font-medium")
  label.append(element("span", "", text), control)
  parent.append(label)
}

export function reveal(ctx: ClientContext, client: ManagedOAuthClient) {
  if (ctx.signal.aborted) return
  const { l, host, trigger, signal } = ctx
  const modal = openDialog(trigger, {
    title: client.client_name || l.clientSecret,
    titleIcon: "code",
    description: l.clientSecretWarning,
    signal
  })
  const id = element("input", `${inputStyle} font-mono text-xs`)
  id.readOnly = true
  id.value = client.client_id
  labelControl(modal.body, l.clientId, id)
  const secret = element("input", `${inputStyle} font-mono text-xs`)
  secret.readOnly = true
  secret.value = client.client_secret ?? ""
  labelControl(modal.body, l.clientSecret, secret)
  const copyLabel =
    host.copyToClipboard ??
    defaultAuthLocale.localization.settings.copyToClipboard
  const copy = element(
    "button",
    buttonVariants({ variant: "ghost", size: "icon-sm" }),
    "⧉"
  )
  copy.type = "button"
  copy.setAttribute("aria-label", copyLabel)
  copy.addEventListener(
    "click",
    () =>
      void modal.run(async () => {
        if (!secret.value) return
        await host.copy(secret.value)
        copy.textContent = "✓"
        copy.setAttribute(
          "aria-label",
          host.copiedToClipboard ??
            defaultAuthLocale.localization.settings.copiedToClipboard
        )
      }, l.tryAgain)
  )
  const copyGroup = element("div", "relative")
  const secretField = secret.closest("label")
  if (secretField) copyGroup.append(secretField)
  copy.classList.add("absolute", "bottom-1", "right-1")
  copyGroup.append(copy)
  modal.body.append(copyGroup)
  modal.dialog.addEventListener(
    "close",
    () => {
      secret.value = ""
      if (!signal.aborted) ctx.changed()
    },
    { once: true }
  )
  modal.button(l.continue, "default", modal.close)
  modal.show()
}

export function editClient(
  ctx: ClientContext,
  client?: Omit<ManagedOAuthClient, "client_secret" | "redirect_uris"> & {
    redirect_uris: readonly string[]
  }
) {
  const { l, host, trigger, signal } = ctx
  const modal = openDialog(trigger, {
    title: client ? l.editClient : l.createClient,
    titleIcon: client ? "edit" : "plus",
    description: l.oauthClientsDescription,
    signal
  })
  modal.body.classList.replace("gap-4", "gap-6")
  const form = element("form", "grid gap-5")
  modal.body.append(form)
  const input = (label: string, initial = "", type = "text") => {
    const field = element("input", inputStyle)
    field.type = type
    field.value = initial
    labelControl(form, label, field)
    return field
  }
  const name = input(l.clientName, client?.client_name)
  name.required = true
  const typeHost = element("div", "min-w-0")
  form.append(typeHost)
  const urlField = element("div", "grid gap-2")
  form.append(urlField)
  const urls = element(
    "textarea",
    inputVariants({
      class:
        "field-sizing-content h-auto min-h-16 rounded-lg bg-transparent px-2.5 py-2 text-base shadow-none focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
    })
  )
  urls.rows = 3
  urls.required = true
  urls.value = client?.redirect_uris.join("\n") ?? ""
  labelControl(urlField, l.redirectUrls, urls)
  urlField.append(
    element(
      "p",
      "text-sm leading-normal text-muted-foreground",
      l.redirectUrlsDescription
    )
  )
  const website = input(l.applicationUrl, client?.client_uri, "url")
  const logo = input(l.logoUrl, client?.logo_uri, "url")
  const scope = input(l.scopes, client?.scope)
  scope.placeholder = "openid profile email"
  modal.button(l.cancel, "outline", modal.close)
  const submit = element(
    "button",
    footerButtonClass(),
    client ? l.saveChanges : l.createClient
  )
  submit.type = "submit"
  modal.footer.classList.replace("mt-4", "mt-1")
  form.append(modal.footer)
  modal.footer.append(submit)
  const dismiss = element(
    "button",
    buttonVariants({
      variant: "ghost",
      size: "icon-sm",
      class: "absolute top-2 right-2 rounded-md"
    }),
    "×"
  )
  dismiss.type = "button"
  dismiss.setAttribute("aria-label", "Close")
  dismiss.addEventListener("click", modal.close)
  modal.dialog.append(dismiss)
  const required =
    host.fieldRequired ?? defaultAuthLocale.localization.auth.fieldRequired
  const validate = () => {
    name.setCustomValidity(
      validateStringLength(name.value, {
        trim: true,
        requiredMessage: required
      })?.message ?? ""
    )
    urls.setCustomValidity(
      validateAbsoluteUrlList(urls.value, {
        invalidMessage: l.invalidUrl,
        requiredMessage: required
      })?.message ?? ""
    )
  }
  form.addEventListener("input", validate)
  form.addEventListener("submit", (e) => {
    e.preventDefault()
    validate()
    if (!form.reportValidity()) return
    const clientUri = website.value.trim(),
      logoUri = logo.value.trim(),
      scopes = scope.value.trim()
    const values = {
      client_name: name.value.trim(),
      application_type:
        new FormData(form).get("applicationType") === "native"
          ? ("native" as const)
          : ("web" as const),
      redirect_uris: [
        ...new Set(
          urls.value
            .split(/\r?\n/u)
            .map((line) => line.trim())
            .filter(Boolean)
        )
      ],
      // Omission preserves a merge manager's old value. Send the empty string only when clearing it.
      ...((clientUri || client?.client_uri) && { client_uri: clientUri }),
      ...((logoUri || client?.logo_uri) && { logo_uri: logoUri }),
      ...((scopes || client?.scope) && { scope: scopes })
    }
    void modal.run(async () => {
      if (client) {
        await host.manager.update(host.owner, client.client_id, values)
        if (signal.aborted) return
        modal.close()
        ctx.changed()
      } else {
        const created = await host.manager.create(host.owner, values)
        if (signal.aborted) return
        modal.close()
        reveal(ctx, created)
      }
    }, l.tryAgain)
  })
  modal.show()
  applicationTypeField(typeHost, {
    initial: client?.application_type ?? "web",
    l,
    dialog: modal.dialog
  })
}
