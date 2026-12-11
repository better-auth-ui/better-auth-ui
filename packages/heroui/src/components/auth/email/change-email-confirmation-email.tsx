import {
  ChangeEmailConfirmationEmail as ChangeEmailConfirmationEmailPrimitive,
  type ChangeEmailConfirmationEmailProps
} from "@better-auth-ui/react/email"
import { cn } from "@heroui/react"
import type { JSX } from "react/jsx-runtime"
import { definedProps } from "../../../lib/defined-props"

export type { ChangeEmailConfirmationEmailProps } from "@better-auth-ui/react/email"

export function ChangeEmailConfirmationEmail({
  colors,
  classNames,
  ...props
}: ChangeEmailConfirmationEmailProps): JSX.Element {
  return (
    <ChangeEmailConfirmationEmailPrimitive
      colors={{
        light: {
          background: "#F5F5F5",
          primary: "#0285F7",
          primaryForeground: "#FCFCFC",
          ...colors?.light
        },
        dark: {
          background: "#060607",
          primary: "#0584F6",
          primaryForeground: "#FCFCFC",
          ...colors?.dark
        }
      }}
      classNames={{
        ...classNames,
        ...definedProps({
          card: cn("border-none rounded-3xl", classNames?.card),
          button: cn("rounded-full", classNames?.button)
        })
      }}
      {...props}
    />
  )
}
