import type { Component } from "effect/ui"
import type { Html } from "effect/ui/html"
import type { Checkbox } from "effect/ui/kit"
import { cn } from "#lib/cn"

type CheckboxParts = Component.Headless.Parts<typeof Checkbox>

type ClassOption = {
  readonly class?: string | undefined
}

export const checkboxRoot = <Msg>(
  h: Html.H<Msg>,
  checkbox: CheckboxParts,
  options: ClassOption = {}
) =>
  checkbox.root(
    h.button.class(
      cn(
        "inline-grid size-4 shrink-0 place-items-center rounded-xs border border-input bg-background p-0 " +
          "text-brand-foreground shadow-sm transition-colors duration-150 hover:border-muted-foreground " +
          "data-[checked]:border-brand data-[checked]:bg-brand " +
          "data-[indeterminate]:border-brand data-[indeterminate]:bg-brand " +
          "data-[readonly]:cursor-default data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
        options.class
      )
    )
  )

export const checkboxIndicator = <Msg>(
  h: Html.H<Msg>,
  checkbox: CheckboxParts,
  options: ClassOption = {}
) =>
  checkbox.indicator(
    h.span.class(
      cn(
        "-mt-0.5 h-[5px] w-[9px] -rotate-45 border-b-[1.5px] border-l-[1.5px] border-current " +
          "data-[unchecked]:hidden " +
          "data-[indeterminate]:mt-0 data-[indeterminate]:h-0 data-[indeterminate]:w-2 " +
          "data-[indeterminate]:rotate-0 data-[indeterminate]:border-l-0",
        options.class
      )
    )
  )

export const checkboxLabel = <Msg>(h: Html.H<Msg>, options: ClassOption = {}) =>
  h.label.class(
    cn(
      "inline-flex cursor-pointer items-center gap-2 text-[13px] leading-4 font-medium select-none " +
        "has-[[data-disabled]]:cursor-not-allowed has-[[data-disabled]]:text-muted-foreground",
      options.class
    )
  )

// Preserve names exported by existing registry installations.
export {
  checkboxRoot as CheckboxRoot,
  checkboxIndicator as CheckboxIndicator,
  checkboxLabel as CheckboxLabel
}
