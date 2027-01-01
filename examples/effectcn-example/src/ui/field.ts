import type { Component } from "effect/ui"
import type { Html } from "effect/ui/html"
import type { Field } from "effect/ui/kit"
import { cn } from "#lib/cn"

export type FieldParts = Component.Headless.Parts<typeof Field>

type ClassOption = {
  readonly class?: string | undefined
}

const orientations = {
  vertical: "flex-col gap-1.5",
  horizontal: "flex-row items-center justify-between gap-4"
} as const

export type FieldOrientation = keyof typeof orientations

export const fieldRoot = <Msg>(
  h: Html.H<Msg>,
  field: FieldParts,
  options: ClassOption & {
    readonly orientation?: FieldOrientation | undefined
  } = {}
) =>
  field.root(
    h.div.class(
      cn(
        "flex w-full min-w-0",
        orientations[options.orientation ?? "vertical"],
        options.class
      )
    )
  )

export const fieldContent = <Msg>(h: Html.H<Msg>, options: ClassOption = {}) =>
  h.div.class(cn("flex min-w-0 flex-col gap-0.5", options.class))

export const fieldLabel = <Msg>(
  h: Html.H<Msg>,
  field: FieldParts,
  options: ClassOption = {}
) =>
  field.label(
    h.label.class(
      cn(
        "text-sm leading-snug font-medium data-[disabled]:opacity-50 data-[invalid]:text-destructive",
        options.class
      )
    )
  )

export const fieldLegend = <Msg>(
  h: Html.H<Msg>,
  field: FieldParts,
  options: ClassOption = {}
) =>
  field.legend(
    h.div.class(
      cn(
        "text-sm leading-snug font-medium data-[disabled]:opacity-50 data-[invalid]:text-destructive",
        options.class
      )
    )
  )

/** Needs `described: true` in the field's props, so the control points at it. */
export const fieldDescription = <Msg>(
  h: Html.H<Msg>,
  field: FieldParts,
  options: ClassOption = {}
) =>
  field.description(
    h.p.class(
      cn(
        "m-0 text-xs leading-normal text-muted-foreground data-[disabled]:opacity-50",
        options.class
      )
    )
  )

/** `undefined` unless the field is invalid and enabled: `FieldError(h, field)?.children(message)`. */
export const fieldError = <Msg>(
  h: Html.H<Msg>,
  field: FieldParts,
  options: ClassOption = {}
) =>
  field.error(
    h.div.class(cn("text-xs leading-normal text-destructive", options.class))
  )

// Preserve names exported by existing registry installations.
export {
  fieldRoot as FieldRoot,
  fieldContent as FieldContent,
  fieldLabel as FieldLabel,
  fieldLegend as FieldLegend,
  fieldDescription as FieldDescription,
  fieldError as FieldError
}
