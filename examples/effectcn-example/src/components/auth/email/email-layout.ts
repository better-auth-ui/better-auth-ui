import { Array, Record, Schema } from "effect"
import { Head } from "effect/ui"
import { HtmlHead, type Html, type HtmlServer } from "effect/ui/html"

const light = {
  background: "#F5F5F5",
  border: "#E5E5E5",
  card: "#FFFFFF",
  cardForeground: "#0A0A0A",
  foreground: "#262626",
  muted: "#F5F5F5",
  mutedForeground: "#737373",
  primary: "#171717",
  primaryForeground: "#FAFAFA"
}
const dark = {
  background: "#0A0A0A",
  border: "#2E2E2E",
  card: "#171717",
  cardForeground: "#FAFAFA",
  foreground: "#D4D4D4",
  muted: "#212121",
  mutedForeground: "#A1A1A1",
  primary: "#E5E5E5",
  primaryForeground: "#171717"
}

const optionalText = Schema.optionalKey(Schema.String)

const Palette = Schema.Struct({
  background: optionalText,
  border: optionalText,
  card: optionalText,
  cardForeground: optionalText,
  foreground: optionalText,
  muted: optionalText,
  mutedForeground: optionalText,
  primary: optionalText,
  primaryForeground: optionalText
})

const EmailColorsSchema = Schema.Struct({
  light: Schema.optionalKey(Palette),
  dark: Schema.optionalKey(Palette)
})
export type EmailColors = typeof EmailColorsSchema.Type

const EmailClassNamesSchema = Schema.Struct({
  body: optionalText,
  container: optionalText,
  card: optionalText,
  logo: optionalText,
  title: optionalText,
  content: optionalText,
  button: optionalText,
  description: optionalText,
  separator: optionalText,
  link: optionalText,
  poweredBy: optionalText,
  codeBlock: optionalText
})
export type EmailClassNames = typeof EmailClassNamesSchema.Type

export const brandingFields = {
  appName: optionalText,
  logoURL: Schema.optionalKey(
    Schema.Union([
      Schema.String,
      Schema.Struct({ light: Schema.String, dark: Schema.String })
    ])
  ),
  colors: Schema.optionalKey(EmailColorsSchema),
  classNames: Schema.optionalKey(EmailClassNamesSchema),
  poweredBy: Schema.optionalKey(Schema.Boolean),
  darkMode: Schema.optionalKey(Schema.Boolean),
  head: Schema.optionalKey(
    Schema.Struct({
      title: optionalText,
      meta: Schema.optionalKey(
        Schema.Array(
          Schema.Struct({ name: Schema.String, content: Schema.String })
        )
      )
    })
  )
}

export const sharedEmailFields = {
  ...brandingFields,
  email: optionalText,
  expirationMinutes: Schema.optionalKey(Schema.Number)
}

export const EmailProps = Schema.Struct({
  url: Schema.String,
  ...sharedEmailFields
})
type LayoutProps = Omit<typeof EmailProps.Type, "url">

export const sharedLocalization = {
  LOGO: "Logo",
  EMAIL_SENT_BY: "Email sent by {appName}.",
  POWERED_BY_BETTER_AUTH: "Powered by {betterAuth}"
}

export const commonLocalization = {
  ...sharedLocalization,
  OR_COPY_AND_PASTE_URL: "Or copy and paste this URL into your browser:",
  THIS_LINK_EXPIRES_IN_MINUTES:
    "This link expires in {expirationMinutes} minutes."
}

export const sharedLocalizationFields = {
  LOGO: optionalText,
  EMAIL_SENT_BY: optionalText,
  POWERED_BY_BETTER_AUTH: optionalText
}

export const localizationFields = {
  ...sharedLocalizationFields,
  OR_COPY_AND_PASTE_URL: optionalText,
  THIS_LINK_EXPIRES_IN_MINUTES: optionalText
}

type LinkCopy = typeof commonLocalization & { action: string }

type CodeCopy = {
  verificationCode: string
  THIS_CODE_EXPIRES_IN_MINUTES: string
  LOGO: string
  EMAIL_SENT_BY: string
  POWERED_BY_BETTER_AUTH: string
}

type AccountCopy = typeof sharedLocalization & {
  action: string
  expiry: string
  OR_COPY_AND_PASTE_URL?: string
}

type Copy = (LinkCopy | CodeCopy | AccountCopy) & {
  supportEmail?: string | undefined
  detailTitle?: string | undefined
  rows?: readonly {
    label: string
    value: string | undefined
    primary?: boolean
  }[]
  warning?: string
  emphasizeWarning?: boolean
  invitation?: {
    inviterName?: string
    inviterEmail?: string
    organizationName?: string
    organizationLogoURL?: LayoutProps["logoURL"]
    role?: string
    logoAlt: string
  }
  preview: string
  title: string
  intro: string
  notice: string
}

function palette(
  defaults: typeof light,
  overrides: typeof Palette.Type | undefined
) {
  const result = { ...defaults }
  for (const key of Record.keys(defaults)) {
    const value = overrides?.[key]
    if (
      value &&
      /^(?:#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})|[a-z]+|(?:rgba?|hsla?|oklch)\([\d.,% /+-]+\))$/iu.test(
        value
      )
    )
      result[key] = value
  }
  return result
}

function darkStyles(c: typeof dark, code: boolean) {
  return `@media (prefers-color-scheme: dark) {
.bg-background{background-color:${c.background}!important}${code ? `.bg-muted{background-color:${c.muted}!important}` : ""}
.bg-card{background-color:${c.card}!important;color:${c.cardForeground}!important}
.bg-primary{background-color:${c.primary}!important;color:${c.primaryForeground}!important}
.border-border{border-color:${c.border}!important}
.text-muted-foreground{color:${c.mutedForeground}!important}
.text-primary{color:${c.primary}!important}
.logo-light{display:none!important}.logo-dark{display:block!important}
*{box-shadow:none!important}
}`
}

export function emailHead({ props }: { readonly props: LayoutProps }) {
  const scheme = props.darkMode === false ? "light" : "light dark"
  return [
    HtmlHead.bodyClass(`bg-background ${props.classNames?.body ?? ""}`),
    ...Array.map(props.head?.meta ?? [], ({ name, content }) =>
      HtmlHead.meta({ name, content })
    ),
    HtmlHead.meta({ name: "color-scheme", content: scheme }),
    HtmlHead.meta({ name: "supported-color-schemes", content: scheme }),
    ...(props.head?.title ? [Head.title(props.head.title)] : [])
  ]
}

export function emailDocument(
  page: HtmlServer.Rendered<null>,
  props: LayoutProps,
  variant: "link" | "otp" | "details" = "link"
) {
  if (page.failures.length > 0)
    throw new Error("Email rendering failed", { cause: page.failures })
  const background = palette(light, props.colors?.light).background
  const styles =
    props.darkMode === false
      ? ""
      : darkStyles(palette(dark, props.colors?.dark), variant !== "link")
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${page.head}<style>${styles}</style></head><body ${page.bodyAttributes} style="background-color:${background};font-family:ui-sans-serif,system-ui,sans-serif">${page.html}</body></html>`
}

function webURL(url: string) {
  return /^https?:\/\//iu.test(url) && URL.canParse(url)
}

function logos(
  h: Html.H<never>,
  props: LayoutProps,
  copy: Copy,
  organization = false
) {
  const logo = organization
    ? copy.invitation?.organizationLogoURL
    : props.logoURL
  const size = organization ? "56" : "48"
  if (!logo) return false
  const image = (url: string, variant?: "logo-light" | "logo-dark") =>
    (webURL(url) || /^\/[a-z\d][\w./-]*$/iu.test(url)) &&
    h.img
      .class(variant, props.classNames?.logo)
      .attr("src", url)
      .attr(
        "alt",
        organization
          ? (copy.invitation?.logoAlt ?? copy.LOGO)
          : props.appName || copy.LOGO
      )
      .attr("width", size)
      .attr("height", size)
      .style({
        display: variant === "logo-dark" ? "none" : "block",
        margin: organization ? "0 0 20px" : "0 auto 32px",
        ...(organization && { borderRadius: "6px" })
      })
  return typeof logo === "string"
    ? image(logo)
    : [image(logo.light, "logo-light"), image(logo.dark, "logo-dark")]
}

function emailLink(
  h: Html.H<never>,
  {
    email,
    color,
    className,
    underline
  }: {
    readonly email: string | undefined
    readonly color: string
    readonly className?: string | undefined
    readonly underline?: boolean
  }
) {
  if (!email || !/^[^\s?#%&<>"@]+@[^\s?#%&<>"@]+$/u.test(email)) return email
  return h.a
    .class("text-primary", className)
    .attr("href", `mailto:${email}`)
    .style({
      color,
      fontWeight: underline ? "400" : "500",
      textDecoration: underline ? "underline" : "none"
    })
    .children(email)
}

function invitationText(
  h: Html.H<never>,
  {
    text,
    invitation,
    appName,
    color
  }: {
    readonly text: string
    readonly invitation: NonNullable<Copy["invitation"]>
    readonly appName: string
    readonly color: string
  }
) {
  const { inviterName, inviterEmail, organizationName, role } = invitation
  const message = text
    .replace(" ({inviterEmail})", inviterEmail ? " ({inviterEmail})" : "")
    .replace(" on {appName}", appName ? " on {appName}" : "")
    .replace(" as a {role}", role ? " as a {role}" : "")
    .replace(
      "to join {organizationName}",
      organizationName ? "to join {organizationName}" : "to join"
    )
  return Array.map(
    message.split(
      /(\{(?:inviterName|inviterEmail|organizationName|appName|role)\})/u
    ),
    (part) => {
      switch (part) {
        case "{inviterName}": {
          return inviterName
            ? h.span.style({ fontWeight: "500" }).children(inviterName)
            : !inviterEmail && "Someone"
        }
        case "{inviterEmail}": {
          return emailLink(h, { email: inviterEmail, color })
        }
        case "{organizationName}": {
          return organizationName
        }
        case "{appName}": {
          return appName
        }
        case "{role}": {
          return role
        }
        default: {
          return part
        }
      }
    }
  )
}

function introduction(
  h: Html.H<never>,
  props: LayoutProps,
  copy: Copy,
  c: typeof light
) {
  const { email, appName = "" } = props
  const parts = copy.intro.split(/(\{email(?:Address)?\})/u)
  return h.p
    .class(props.classNames?.content)
    .style({ fontSize: "14px", lineHeight: "20px", margin: "16px 0" })
    .children(
      copy.invitation
        ? invitationText(h, {
            text: copy.intro,
            invitation: copy.invitation,
            appName,
            color: c.primary
          })
        : Array.map(parts, (part, index) => {
            if (index % 2 === 1) {
              return emailLink(h, { email, color: c.primary })
            }
            return part
              .replaceAll("{appName}", () => appName)
              .replaceAll(/\s{2,}/gu, " ")
          })
    )
}

function accountDetails(
  h: Html.H<never>,
  {
    copy,
    props,
    c
  }: {
    readonly copy: Copy
    readonly props: LayoutProps
    readonly c: typeof light
  }
) {
  const rows = Array.filter(copy.rows ?? [], (row) => !!row.value)
  if (!copy.detailTitle && Array.isReadonlyArrayEmpty(rows)) return false
  const label = (text: string, margin: string) =>
    h.p
      .class("text-muted-foreground", props.classNames?.description)
      .style({
        margin,
        fontSize: "12px",
        lineHeight: "16px",
        color: c.mutedForeground
      })
      .children(text)
  return h.div
    .class("bg-muted border-border", props.classNames?.codeBlock)
    .style({
      margin: "24px 0",
      padding: "16px",
      border: `1px solid ${c.border}`,
      backgroundColor: c.muted
    })
    .children(
      copy.detailTitle && label(copy.detailTitle, "0 0 12px"),
      Array.flatMap(rows, ({ label: title, value, primary }, index) => {
        const content = h.p.class(props.classNames?.content)
        const typography = { fontSize: "14px", lineHeight: "20px" }
        if (copy.detailTitle)
          return [
            content
              .style({ ...typography, margin: index === 0 ? "0" : "8px 0 0" })
              .children(
                h.span
                  .style({ fontWeight: "600" })
                  .children(title, h.span.children(":")),
                " ",
                h.span.children(value)
              )
          ]
        return [
          label(title, index === 0 ? "0 0 8px" : "16px 0 8px"),
          content
            .class(primary && "text-primary")
            .style({
              ...typography,
              margin: "0",
              fontWeight: "600",
              ...(primary && { color: c.primary })
            })
            .children(value)
        ]
      })
    )
}

function footer(
  h: Html.H<never>,
  props: LayoutProps,
  copy: Copy,
  c: typeof light
) {
  const { expirationMinutes = 60, appName, classNames } = props
  const code = "verificationCode" in copy
  let expiry = ""
  if ("expiry" in copy) expiry = copy.expiry
  else if (code || expirationMinutes) {
    const expiryText = code
      ? copy.THIS_CODE_EXPIRES_IN_MINUTES
      : copy.THIS_LINK_EXPIRES_IN_MINUTES
    expiry = expiryText.replaceAll(
      "{expirationMinutes}",
      String(expirationMinutes)
    )
  }
  const sender = appName
    ? copy.EMAIL_SENT_BY.replaceAll("{appName}", () => appName)
    : ""
  const details =
    expiry && sender && (!("expiry" in copy) || copy.invitation)
      ? [h.span.children(expiry), " ", h.span.children(sender)]
      : `${expiry} ${sender}`.trim()
  const muted = {
    fontSize: "12px",
    lineHeight: "16px",
    color: c.mutedForeground
  }
  const notice =
    !("supportEmail" in copy) || copy.supportEmail
      ? copy.notice
      : copy.notice
          .replaceAll("{supportEmail}", "")
          .replaceAll(/\s{2,}/gu, " ")
          .replaceAll(" .", ".")
  const [before, after] = copy.POWERED_BY_BETTER_AUTH.split("{betterAuth}")
  return [
    h.hr.class("border-border", classNames?.separator).style({
      margin: "24px 0",
      width: "100%",
      border: `1px solid ${c.border}`
    }),
    !!details &&
      h.p
        .class("text-muted-foreground", classNames?.description)
        .style({ ...muted, margin: "0 0 12px" })
        .children(details),
    h.p
      .class("text-muted-foreground", classNames?.description)
      .style({ ...muted, margin: code ? "12px 0 16px" : "0" })
      .children(
        "supportEmail" in copy
          ? Array.map(notice.split(/(\{supportEmail\})/u), (part) =>
              part === "{supportEmail}"
                ? emailLink(h, {
                    email: copy.supportEmail,
                    color: c.primary,
                    className: classNames?.link,
                    underline: true
                  })
                : part
            )
          : copy.notice
      ),
    props.poweredBy &&
      h.p
        .class("text-muted-foreground", classNames?.poweredBy)
        .style({
          ...muted,
          fontSize: "11px",
          lineHeight: "24px",
          margin: "16px 0 0",
          textAlign: "center"
        })
        .children(
          before,
          after !== undefined &&
            h.a
              .class("text-primary", classNames?.link)
              .attr("href", "https://better-auth.com")
              .style({ color: c.primary, textDecoration: "underline" })
              .children("better-auth"),
          after
        )
  ]
}

function emailAction(
  h: Html.H<never>,
  props: LayoutProps & { url?: string },
  copy: Copy,
  c: typeof light
) {
  const { classNames, url = "" } = props
  if ("verificationCode" in copy) {
    return h.div
      .class("bg-muted border-border", classNames?.codeBlock)
      .style({
        margin: "24px 0",
        padding: "24px",
        border: `1px solid ${c.border}`,
        backgroundColor: c.muted
      })
      .children(
        h.p
          .class(classNames?.title)
          .style({
            margin: "0",
            textAlign: "center",
            fontSize: "36px",
            lineHeight: "36px",
            fontWeight: "600",
            letterSpacing: "0.1em"
          })
          .children(copy.verificationCode)
      )
  }
  if (!("OR_COPY_AND_PASTE_URL" in copy) && !webURL(url)) return false
  const safeURL = webURL(url) ? url : "#"
  return [
    h.div.style({ margin: "24px 0" }).children(
      h.a
        .attr("href", safeURL)
        .class("bg-primary", classNames?.button)
        .style({
          display: "inline-block",
          whiteSpace: copy.invitation ? "normal" : "nowrap",
          padding: "10px 24px",
          backgroundColor: c.primary,
          color: c.primaryForeground,
          fontSize: "14px",
          lineHeight: "20px",
          fontWeight: "500",
          textDecoration: "none"
        })
        .children(copy.action)
    ),
    copy.OR_COPY_AND_PASTE_URL &&
      h.p
        .class("text-muted-foreground", classNames?.description)
        .style({
          margin: "0 0 12px",
          fontSize: "12px",
          lineHeight: "16px",
          color: c.mutedForeground
        })
        .children(copy.OR_COPY_AND_PASTE_URL),
    "OR_COPY_AND_PASTE_URL" in copy &&
      h.a
        .attr("href", safeURL)
        .class("text-primary", classNames?.link)
        .style({
          wordBreak: "break-all",
          fontSize: "12px",
          color: c.primary,
          textDecoration: "none"
        })
        .children(safeURL)
  ]
}

export function emailLayout(
  h: Html.H<never>,
  props: LayoutProps & { url?: string },
  copy: Copy
) {
  const { classNames } = props
  const c = palette(light, props.colors?.light)
  const intro = props.email
    ? copy.intro
    : copy.intro.replaceAll(/\{email(?:Address)?\}/gu, "").replaceAll(" .", ".")
  return h.table
    .attr("role", "presentation")
    .attr("width", "100%")
    .attr("cellspacing", "0")
    .attr("cellpadding", "0")
    .class(classNames?.container)
    .style({
      maxWidth: "576px",
      margin: "auto",
      padding: "40px 8px",
      ...(copy.invitation && {
        tableLayout: "fixed",
        overflowWrap: "anywhere"
      })
    })
    .children(
      h.tbody(
        h.tr(
          h.td
            .class("bg-card border-border", classNames?.card)
            .style({
              backgroundColor: c.card,
              color: c.cardForeground,
              border: `1px solid ${c.border}`,
              padding: "32px"
            })
            .children(
              h.div
                .style({ display: "none", maxHeight: "0", overflow: "hidden" })
                .children(copy.preview),
              logos(h, props, copy),
              h.h1
                .class(classNames?.title)
                .style({
                  margin: "0 0 20px",
                  fontSize: "24px",
                  lineHeight: "32px",
                  fontWeight: "600"
                })
                .children(copy.title),
              copy.invitation && logos(h, props, copy, true),
              introduction(h, props, { ...copy, intro }, c),
              copy.rows && accountDetails(h, { props, copy, c }),
              copy.warning &&
                h.p
                  .class(classNames?.content)
                  .style({
                    fontSize: "14px",
                    lineHeight: "20px",
                    margin: "16px 0",
                    ...(copy.emphasizeWarning && { fontWeight: "600" })
                  })
                  .children(copy.warning),
              emailAction(h, props, copy, c),
              footer(h, props, copy, c)
            )
        )
      )
    )
}
