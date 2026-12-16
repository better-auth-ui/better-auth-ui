import { defaultThemePresentation } from "@better-auth-ui/effect-ui"
import { Array, Match } from "effect"
import { card, cardContent } from "../../ui/card"
import { AccountSettingsDef, Message, type Theme } from "./definition"
import { themePreview } from "./theme-preview"

type ThemeChoice = { value: Theme; label: string }

// Lucide Monitor, Sun and Moon in the shadcn Appearance component.
const glyph = AccountSettingsDef.fragment((h, theme: Theme) =>
  Match.value(theme).pipe(
    Match.when("system", () => [
      h.rect.attrs({ width: "20", height: "14", x: "2", y: "3", rx: "2" }),
      h.line.attrs({ x1: "8", x2: "16", y1: "21", y2: "21" }),
      h.line.attrs({ x1: "12", x2: "12", y1: "17", y2: "21" })
    ]),
    Match.when("light", () => [
      h.circle.attrs({ cx: "12", cy: "12", r: "4" }),
      h.path.attr("d", "M12 2v2"),
      h.path.attr("d", "M12 20v2"),
      h.path.attr("d", "m4.93 4.93 1.41 1.41"),
      h.path.attr("d", "m17.66 17.66 1.41 1.41"),
      h.path.attr("d", "M2 12h2"),
      h.path.attr("d", "M20 12h2"),
      h.path.attr("d", "m6.34 17.66-1.41 1.41"),
      h.path.attr("d", "m19.07 4.93-1.41 1.41")
    ]),
    Match.when("dark", () => [
      h.path.attr(
        "d",
        "M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"
      )
    ]),
    Match.exhaustive
  )
)

const themeGlyph = AccountSettingsDef.fragment((h, theme: Theme) =>
  h.svg
    .attrs({
      "aria-hidden": "true",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round"
    })
    .class("size-4 text-muted-foreground")
    .children(...glyph(h, theme))
)

const themeRadio = AccountSettingsDef.fragment((h, theme: Theme) =>
  h.span
    .class("relative mt-px flex size-4 shrink-0 items-center justify-center")
    .children(
      h.input
        .attrs({
          type: "radio",
          name: h.id("theme-radio"),
          "aria-labelledby": h.id("theme-choice", theme),
          value: theme,
          checked: h.props.theme === theme ? "" : undefined
        })
        .class(
          "peer size-4 appearance-none rounded-full border border-input outline-none checked:border-primary checked:bg-primary focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 dark:checked:bg-primary"
        )
        .on("change", Message.PickedTheme({ theme })),
      h.span
        .attr("aria-hidden", "true")
        .class(
          "pointer-events-none absolute hidden size-2 rounded-full bg-primary-foreground peer-checked:block"
        )
    )
)

const themeChoice = AccountSettingsDef.fragment(
  (h, { value, label }: ThemeChoice) =>
    h.label
      .key(value)
      .class(
        "flex min-w-0 flex-col gap-2 rounded-lg border p-2.5 text-sm font-medium select-none has-checked:border-primary/30 has-checked:bg-primary/5 dark:has-checked:border-primary/20 dark:has-checked:bg-primary/10"
      )
      .children(
        h.span
          .class("flex items-center justify-between gap-2")
          .children(
            h.span
              .id(h.id("theme-choice", value))
              .class("flex w-fit items-center gap-2")
              .children(themeGlyph(h, value), label),
            themeRadio(h, value)
          ),
        themePreview(h, value)
      )
)

const themeChoices = AccountSettingsDef.fragment((h) => {
  const { themes, localization } =
    h.props.themePresentation ?? defaultThemePresentation
  return h.div.class("flex w-full flex-col gap-2").children(
    h.div
      .id(h.id("theme"))
      .class("text-sm leading-snug font-medium select-none")
      .children(localization.theme),
    h.div
      .attrs({ role: "radiogroup", "aria-label": localization.theme })
      .class("grid w-full grid-cols-2 gap-3 sm:grid-cols-3")
      .children(
        ...Array.map(themes, (value) =>
          themeChoice(h, { value, label: localization[value] })
        )
      )
  )
})

export const appearance = AccountSettingsDef.fragment((h, className?: string) =>
  h.div.children(
    h.h2
      .class("mb-3 text-sm font-semibold")
      .children(
        (h.props.themePresentation ?? defaultThemePresentation).localization
          .appearance
      ),
    card(h, className === undefined ? {} : { className }).children(
      cardContent(h).children(themeChoices(h))
    )
  )
)
