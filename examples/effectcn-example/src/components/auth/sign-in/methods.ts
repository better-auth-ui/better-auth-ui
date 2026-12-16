import { LastUsedBadge } from "../last-used-badge"
import { Array } from "effect"
import { Separator } from "#ui/separator"
import { type SignInCopy, SignInDefinition } from "./definition"
import { nova } from "./styles"

const githubGlyph = SignInDefinition.fragment((h) =>
  h.svg.attrs({ viewBox: "0 0 24 24", "aria-hidden": "true" }).children(
    h.path.attrs({
      fill: "currentColor",
      d: "M12 .297c-6.63 0-12 5.373-12 12c0 5.303 3.438 9.8 8.205 11.385c.6.113.82-.258.82-.577c0-.285-.01-1.04-.015-2.04c-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729c1.205.084 1.838 1.236 1.838 1.236c1.07 1.835 2.809 1.305 3.495.998c.108-.776.417-1.305.76-1.605c-2.665-.3-5.466-1.332-5.466-5.93c0-1.31.465-2.38 1.235-3.22c-.135-.303-.54-1.523.105-3.176c0 0 1.005-.322 3.3 1.23c.96-.267 1.98-.399 3-.405c1.02.006 2.04.138 3 .405c2.28-1.552 3.285-1.23 3.285-1.23c.645 1.653.24 2.873.12 3.176c.765.84 1.23 1.91 1.23 3.22c0 4.61-2.805 5.625-5.475 5.92c.42.36.81 1.096.81 2.22c0 1.606-.015 2.896-.015 3.286c0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"
    })
  )
)

const providerGlyph = SignInDefinition.fragment((h, paths: readonly string[]) =>
  h.svg
    .attrs({
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true"
    })
    .children(...Array.map(paths, (path) => h.path.attr("d", path)))
)

export const phoneEntry = SignInDefinition.fragment(
  (
    h,
    options: {
      readonly href: string
      readonly label: string
      readonly disabled: boolean
    }
  ) =>
    h.a
      .attrs({
        href: options.disabled ? undefined : options.href,
        role: "link",
        "aria-disabled": options.disabled ? "true" : undefined,
        tabindex: options.disabled ? "-1" : undefined,
        "data-slot": "button",
        "data-variant": "outline",
        "data-size": "default"
      })
      .class(
        nova.provider,
        "w-full",
        options.disabled && "pointer-events-none opacity-50"
      )
      .children(
        h.svg
          .attrs({
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            "stroke-width": "2",
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
            "aria-hidden": "true",
            "data-icon": "inline-start"
          })
          .children(
            h.rect.attrs({
              x: "5",
              y: "2",
              width: "14",
              height: "20",
              rx: "2"
            }),
            h.path.attr("d", "M12 18h.01")
          ),
        options.label
      )
)

const methodButton = SignInDefinition.fragment(
  (
    h,
    copy: SignInCopy,
    provider: string,
    icon: ReturnType<typeof githubGlyph>,
    providerId?: string
  ) => {
    const { exampleLayout } = h.props
    const github = providerId === "github" && h.props.githubEnabled === true
    return h.button
      .attrs({
        type: "button",
        "data-example-github": github ? "true" : undefined,
        "aria-disabled": github ? undefined : "true",
        disabled: exampleLayout && !github ? "" : undefined,
        tabindex: exampleLayout && !github ? "-1" : undefined,
        "data-slot": "button",
        "data-variant": "outline",
        "data-size": "default"
      })
      .class(nova.provider, exampleLayout && "disabled:opacity-100!")
      .children(
        icon,
        copy.continueWith.replace("{{provider}}", provider),
        providerId &&
          LastUsedBadge(h, {
            key: providerId,
            props: { method: providerId, floating: true }
          })
      )
  }
)

const entryGlyph = SignInDefinition.fragment((h) =>
  h.svg.attrs({
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true"
  })
)

const exampleMethods = SignInDefinition.fragment(
  (h) =>
    [
      [
        "Magic Link",
        entryGlyph(h).children(
          h.path.attr("d", "m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7"),
          h.rect.attrs({ x: "2", y: "4", width: "20", height: "16", rx: "2" })
        )
      ],
      [
        "Email Code",
        entryGlyph(h).children(
          h.path.attr(
            "d",
            "M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"
          ),
          h.circle.attrs({
            cx: "16.5",
            cy: "7.5",
            r: ".5",
            fill: "currentColor"
          })
        )
      ],
      [
        "Passkey",
        providerGlyph(h, [
          "M12 11v2",
          "M15.78 21.2c.2-1.04.72-2.7.72-5.7v-4a4.5 4.5 0 0 0-9 0v2",
          "M2 12a10 10 0 0 1 18-6",
          "M2 16h.01",
          "M21.8 16c.2-2 .131-5.354 0-6",
          "M5 19.5c.5-1.5 1-3.5 1-5.5v-2",
          "M9 22c1-2 1.5-3.5 1.5-6",
          "M12.5 22c.5-1.5 1-3.5 1-6"
        ])
      ]
    ] as const
)

const socialProviders = SignInDefinition.fragment(
  (h) =>
    [
      ["GitHub", githubGlyph(h)],
      [
        "Google",
        h.svg.attrs({ viewBox: "0 0 16 16", "aria-hidden": "true" }).children(
          h.g
            .attrs({
              fill: "none",
              "fill-rule": "evenodd",
              "clip-rule": "evenodd"
            })
            .children(
              h.path.attrs({
                fill: "#f44336",
                d: "M7.209 1.061c.725-.081 1.154-.081 1.933 0a6.57 6.57 0 0 1 3.65 1.82a100 100 0 0 0-1.986 1.93q-1.876-1.59-4.188-.734q-1.696.78-2.362 2.528a78 78 0 0 1-2.148-1.658a.26.26 0 0 0-.16-.027q1.683-3.245 5.26-3.86",
                opacity: "0.987"
              }),
              h.path.attrs({
                fill: "#ffc107",
                d: "M1.946 4.92q.085-.013.161.027a78 78 0 0 0 2.148 1.658A7.6 7.6 0 0 0 4.04 7.99q.037.678.215 1.331L2 11.116Q.527 8.038 1.946 4.92",
                opacity: "0.997"
              }),
              h.path.attrs({
                fill: "#448aff",
                d: "M12.685 13.29a26 26 0 0 0-2.202-1.74q1.15-.812 1.396-2.228H8.122V6.713q3.25-.027 6.497.055q.616 3.345-1.423 6.032a7 7 0 0 1-.51.49",
                opacity: "0.999"
              }),
              h.path.attrs({
                fill: "#43a047",
                d: "M4.255 9.322q1.23 3.057 4.51 2.854a3.94 3.94 0 0 0 1.718-.626q1.148.812 2.202 1.74a6.62 6.62 0 0 1-4.027 1.684a6.4 6.4 0 0 1-1.02 0Q3.82 14.524 2 11.116z",
                opacity: "0.993"
              })
            )
        )
      ]
    ] as const
)

type Entry = { readonly href: string; readonly label: string }

export const exampleMethodButtons = SignInDefinition.fragment(
  (
    h,
    {
      copy,
      emailEntry,
      magicEntry,
      disabled,
      exampleLayout,
      hasPasskey
    }: {
      readonly copy: SignInCopy
      readonly emailEntry: Entry | undefined
      readonly magicEntry: Entry | undefined
      readonly disabled: boolean
      readonly exampleLayout: boolean
      readonly hasPasskey: boolean
    }
  ) => {
    const entries = {
      "Magic Link": magicEntry && {
        ...magicEntry,
        href: h.props.magicLinkHref ?? magicEntry.href
      },
      "Email Code": emailEntry && {
        ...emailEntry,
        href: h.props.emailCodeHref ?? emailEntry.href
      },
      Passkey: undefined
    }
    return Array.map(
      Array.filter(
        exampleMethods(h),
        ([method]) =>
          !!entries[method] ||
          (exampleLayout && !(method === "Passkey" && hasPasskey))
      ),
      ([method, icon]) => {
        const entry = entries[method]
        if (!entry) return methodButton(h, copy, method, icon)
        return h.a
          .attrs({
            href: disabled ? undefined : entry.href,
            role: "link",
            "aria-disabled": disabled ? "true" : undefined,
            "data-slot": "button",
            "data-variant": "outline",
            "data-size": "default"
          })
          .class(nova.provider, "w-full")
          .children(icon, entry.label)
      }
    )
  }
)

export const providerSection = SignInDefinition.fragment(
  (h, copy: SignInCopy) => [
    h.div
      .attr("data-slot", "field-separator")
      .class(nova.separator)
      .children(
        Separator(h)
          .attrs({
            "data-slot": "separator",
            "data-orientation": "horizontal",
            role: "none"
          })
          .attr("class", nova.separatorLine),
        h.span
          .attr("data-slot", "field-separator-content")
          .class(nova.separatorText)
          .children(copy.or)
      ),
    h.div
      .class("gap-3 flex flex-col")
      .children(
        ...(h.props.exampleLayout
          ? [methodButton(h, copy, "GitHub", githubGlyph(h), "github")]
          : Array.map(socialProviders(h), ([provider, icon]) =>
              methodButton(h, copy, provider, icon, provider.toLowerCase())
            ))
      )
  ]
)
