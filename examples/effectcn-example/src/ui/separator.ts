import {
  Separator,
  type SeparatorElement,
  type SeparatorProps
} from "effect/ui/kit"
import { cn } from "#lib/cn"

const base =
  "shrink-0 data-[orientation=horizontal]:w-full data-[orientation=vertical]:self-stretch"

const rule =
  "data-[orientation=horizontal]:h-px data-[orientation=vertical]:min-h-[1em] data-[orientation=vertical]:w-px"

const variants = {
  default: cn(rule, "bg-border"),
  strong: cn(rule, "bg-foreground"),
  brand: cn(rule, "bg-brand"),
  dashed:
    "border-dashed border-input data-[orientation=horizontal]:border-t data-[orientation=vertical]:border-l",
  label:
    "flex items-center gap-3 text-xs leading-none whitespace-nowrap text-muted-foreground " +
    "before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border"
} as const

export type SeparatorVariant = keyof typeof variants

export const separatorVariants = (
  options: {
    readonly variant?: SeparatorVariant | undefined
    readonly class?: string | undefined
  } = {}
): string => cn(base, variants[options.variant ?? "default"], options.class)

export const separator = <Msg, R = never>(
  h: { readonly div: SeparatorElement<Msg> },
  options: {
    readonly variant?: SeparatorVariant | undefined
    readonly class?: string | undefined
    readonly element?: SeparatorElement<Msg, R> | undefined
    readonly props?: SeparatorProps | undefined
  } = {}
): SeparatorElement<Msg, R> =>
  Separator<Msg, R>(h, {
    element: options.element,
    props: options.props
  }).class(separatorVariants(options))

// Preserve names exported by existing registry installations.
export { separator as Separator }
