import type {
  AdditionalField as AdditionalFieldConfig,
  AdditionalFieldFormValue
} from "@better-auth-ui/core"
import type {
  AccountCardProps,
  AuthPlugin as AuthPluginPrimitive,
  AuthPluginComponents as BaseAuthPluginComponents,
  OrganizationCardProps,
  SecurityCardProps,
  UserMenuItemProps
} from "@better-auth-ui/react"
import type { CardProps } from "@heroui/react"
import type { ComponentType, ReactNode } from "react"

import type { SocialLayout } from "../../components/auth/provider-buttons"

/** Props for the heroui `<AdditionalField>` component and `field.render` callbacks. */
export type AdditionalFieldProps = {
  name: string
  field: AdditionalFieldConfig
  value: AdditionalFieldFormValue
  onBlur: () => void
  onChange: (value: AdditionalFieldFormValue) => void
  isInvalid?: boolean | undefined
  errors?: unknown[] | undefined
  isPending?: boolean | undefined
  /** Complete suffix appended to labels for fields that are not required. */
  optionalLabel?: string | undefined
  variant?: CardProps["variant"] | undefined
}

// Lives here (rather than next to `<AdditionalField>`) so the augmentation
// is picked up by consumers who only import from `/plugins`.
declare module "@better-auth-ui/core" {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- declaration merging needs an interface
  interface AuthPluginRegister {
    heroui: AuthPlugin
  }

  // oxlint-disable-next-line typescript/consistent-type-definitions -- declaration merging needs an interface
  interface AdditionalFieldRegister {
    label: ReactNode
    renderProps: AdditionalFieldProps
    renderResult: ReactNode
  }
}

/** Heroui slot component shapes — inherits from the framework-agnostic defaults and narrows slots that receive a heroui variant from the host. */
export type AuthPluginComponents = Omit<
  BaseAuthPluginComponents,
  "securityCards" | "accountCards" | "organizationCards"
> & {
  /** Rendered as cards inside security settings */
  securityCards?:
    | ComponentType<SecurityCardProps & { variant?: CardProps["variant"] }>[]
    | undefined
  /** Rendered as cards inside account settings */
  accountCards?:
    | ComponentType<AccountCardProps & { variant?: CardProps["variant"] }>[]
    | undefined
  /** Rendered as cards inside the active organization's settings */
  organizationCards?:
    | ComponentType<
        OrganizationCardProps & { variant?: CardProps["variant"] }
      >[]
    | undefined
  /** Rendered as items inside the `UserButton` dropdown (e.g. account switcher). */
  userMenuItems?: ComponentType<UserMenuItemProps>[] | undefined
}

/** Props the heroui `<Auth>` router passes to plugin-contributed auth views. */
export type AuthViewProps = {
  className?: string | undefined
  socialLayout?: SocialLayout | undefined
  socialPosition?: "top" | "bottom" | undefined
  variant?: CardProps["variant"] | undefined
}

/** Props the heroui `<Settings>` router spreads onto plugin-contributed settings views. */
export type SettingsViewProps = Omit<CardProps, "children">

/** Heroui plugin type. Plugin authors import this from `@better-auth-ui/heroui`. */
export type AuthPlugin = AuthPluginPrimitive<
  AuthPluginComponents,
  AuthViewProps,
  SettingsViewProps,
  AccountCardProps & { variant?: CardProps["variant"] }
>
