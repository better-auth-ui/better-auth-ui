import { twMerge } from "tailwind-merge"

export const cn = (
  ...classes: readonly (string | false | null | undefined)[]
): string => twMerge(...classes)
