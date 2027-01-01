import {
  AccountSession,
  defaultThemePresentation,
  ThemePresentation
} from "@better-auth-ui/effect-ui"
import { type Component, UiSchema, type View } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { makeTabs, Menu } from "effect/ui/kit"
import { Array, pipe, Redacted, Schema } from "effect"
import { renderUserAvatar, UserIdentity } from "./user-avatar"
import { renderUserView, UserView } from "./user-view"

const UserButtonLink = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  href: Schema.String,
  visibility: Schema.optional(
    Schema.Literals(["authenticated", "unauthenticated", "always"])
  )
})

export const ThemeValue = Schema.Literals(["system", "light", "dark"])
export type UserTheme = typeof ThemeValue.Type

const ThemeTabs = makeTabs({ value: ThemeValue })
const themeRefs = {
  system: Html.ref("SystemThemeTab", "button"),
  light: Html.ref("LightThemeTab", "button"),
  dark: Html.ref("DarkThemeTab", "button")
} as const

export const UserButtonPropsSchema = Schema.Struct({
  theme: Schema.optional(ThemeValue),
  themePresentation: Schema.optionalKey(ThemePresentation),
  user: Schema.optional(UserIdentity),
  isPending: Schema.optional(Schema.Boolean),
  className: Schema.optional(Schema.String),
  size: Schema.optional(Schema.Literals(["default", "icon"])),
  align: Schema.optional(Schema.Literals(["start", "center", "end"])),
  side: Schema.optional(Schema.Literals(["top", "right", "bottom", "left"])),
  sideOffset: Schema.optional(Schema.Number),
  hideSettings: Schema.optional(Schema.Boolean),
  links: Schema.optional(Schema.Array(UserButtonLink)),
  settingsHref: Schema.optional(Schema.String),
  signInHref: Schema.optional(Schema.String),
  signUpHref: Schema.optional(Schema.String),
  signOutHref: Schema.optional(Schema.String)
})

export type UserButtonProps = typeof UserButtonPropsSchema.Type

export const UserButtonEvent = UiSchema.TaggedEnum({
  ThemeChanged: { theme: ThemeValue }
})

const MenuItemProps = Schema.Struct({
  label: Schema.String,
  disabled: Schema.Boolean,
  error: Schema.optional(Schema.String)
})

const SwitchMenu = Schema.Struct({
  label: Schema.String,
  addAccount: Schema.String,
  href: Schema.String,
  open: Schema.Boolean,
  pending: Schema.Boolean,
  loading: Schema.Boolean,
  sessions: Schema.Redacted(Schema.Array(AccountSession)),
  error: Schema.optionalKey(Schema.String),
  standalone: Schema.optionalKey(Schema.Boolean)
})

const SwitchEvents = {
  OpenedSwitcher: {},
  ClosedSwitcher: {},
  PickedSession: { sessionId: Schema.String }
}

const MenuEvent = UiSchema.TaggedEnum({
  ThemeChanged: { theme: ThemeValue },
  PickedMenuItem: {}
})

const ExtendedEvent = UiSchema.TaggedEnum({
  ...SwitchEvents,
  ThemeChanged: { theme: ThemeValue },
  PickedMenuItem: {}
})

const Message = UiSchema.TaggedEnum({
  ...SwitchEvents,
  PickedMenuItem: {},
  Opened: {},
  Closed: {},
  ChangedTheme: { theme: ThemeValue },
  HighlightedTheme: { byKeyboard: Schema.Boolean },
  FocusedTheme: { theme: ThemeValue },
  SettledThemeFocus: {}
})

const icons = {
  switchAccount: ["M3 7h18l-4-4M21 17H3l4 4"],
  next: ["m9 18 6-6-6-6"],
  check: ["m4 12 5 5L20 6"],
  add: ["M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0", "M8 12h8m-4-4v8"],
  chevrons: ["m7 10 5-5 5 5", "m7 14 5 5 5-5"],
  palette: [
    "M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"
  ],
  system: ["M8 21h8", "M12 17v4"],
  light: [
    "M12 2v2",
    "M12 20v2",
    "m4.93 4.93 1.41 1.41",
    "m17.66 17.66 1.41 1.41",
    "M2 12h2",
    "M20 12h2",
    "m6.34 17.66-1.41 1.41",
    "m19.07 4.93-1.41 1.41"
  ],
  dark: [
    "M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"
  ],
  settings: [
    "M12.22 2h-.44a2 2 0 0 0-2 2v.18c0 .72-.38 1.38-1 1.74l-.42.24a2 2 0 0 1-2 0l-.16-.09a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.16.09a2 2 0 0 1 1 1.74v.48a2 2 0 0 1-1 1.74l-.16.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.16-.09a2 2 0 0 1 2 0l.42.24c.62.36 1 1.02 1 1.74V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18c0-.72.38-1.38 1-1.74l.42-.24a2 2 0 0 1 2 0l.16.09a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.16-.09a2 2 0 0 1-1-1.74v-.48a2 2 0 0 1 1-1.74l.16-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.16.09a2 2 0 0 1-2 0l-.42-.24a2 2 0 0 1-1-1.74V4a2 2 0 0 0-2-2z",
    "M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0"
  ],
  signIn: [
    "M10 17l5-5-5-5",
    "M15 12H3",
    "M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"
  ],
  signOut: [
    "M10 17l5-5-5-5",
    "M15 12h6",
    "M9 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4"
  ],
  signUp: ["M2 21a8 8 0 0 1 13.292-6", "M19 16v6", "M22 19h-6"]
} as const

type UserMenuIcon = keyof typeof icons

const menuProps = Schema.Struct({
  ...UserButtonPropsSchema.fields,
  menuItem: Schema.optionalKey(MenuItemProps)
})

const Def = Html.component({
  name: "UserButtonMenu",
  model: Schema.Struct({
    open: Schema.Boolean,
    themeHighlightedByKeyboard: Schema.Boolean
  }),
  message: Message,
  events: ExtendedEvent,
  props: Schema.Struct({
    ...menuProps.fields,
    switchMenu: Schema.optionalKey(SwitchMenu)
  })
})

type MenuParts = Component.Headless.Parts<typeof Menu>

const icon = Def.fragment(
  (
    h,
    {
      name,
      className
    }: { readonly name: UserMenuIcon; readonly className: string }
  ) =>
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
      .class(
        "pointer-events-none shrink-0",
        Schema.is(ThemeValue)(name) ? "size-3" : "size-4",
        className
      )
      .children(
        name === "system" &&
          h.rect.attrs({ width: "20", height: "14", x: "2", y: "3", rx: "2" }),
        name === "light" && h.circle.attrs({ cx: "12", cy: "12", r: "4" }),
        ...Array.map(icons[name], (path) => h.path.attr("d", path)),
        name === "signUp" && h.circle.attrs({ cx: "10", cy: "8", r: "5" }),
        name === "palette" &&
          h.circle.attrs({
            cx: "13.5",
            cy: "6.5",
            r: ".5",
            fill: "currentColor"
          }),
        name === "palette" &&
          h.circle.attrs({
            cx: "17.5",
            cy: "10.5",
            r: ".5",
            fill: "currentColor"
          }),
        name === "palette" &&
          h.circle.attrs({
            cx: "6.5",
            cy: "12.5",
            r: ".5",
            fill: "currentColor"
          }),
        name === "palette" &&
          h.circle.attrs({
            cx: "8.5",
            cy: "7.5",
            r: ".5",
            fill: "currentColor"
          })
      )
)

const menuItemClass =
  "relative flex cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"

const Action = UiSchema.TaggedEnum({
  Switch: { value: Schema.Literal("switch-account"), label: Schema.String },
  Item: { value: Schema.Literal("plugin-item"), ...MenuItemProps.fields },
  Link: {
    value: Schema.String,
    label: Schema.String,
    href: Schema.String,
    glyph: Schema.optionalKey(
      Schema.Literals(["settings", "signIn", "signUp", "signOut"])
    )
  },
  Theme: {
    value: Schema.Literal("theme"),
    label: Schema.String,
    theme: ThemeValue
  }
})

function actions(
  props: typeof Def.props.Type
): readonly (typeof Action.Type)[] {
  const mode = props.user ? "authenticated" : "unauthenticated"
  const links = pipe(
    props.links ?? [],
    Array.filter(
      (link) =>
        !link.visibility ||
        link.visibility === "always" ||
        link.visibility === mode
    ),
    Array.map((link) =>
      Action.Link({
        value: `custom:${link.id}`,
        label: link.label,
        href: link.href
      })
    )
  )
  const themeActions = props.theme
    ? [
        Action.Theme({
          value: "theme",
          label: (props.themePresentation ?? defaultThemePresentation)
            .localization.theme,
          theme: props.theme
        })
      ]
    : []

  const builtInActions = {
    authenticated: () => [
      ...(!props.hideSettings && props.settingsHref
        ? [
            Action.Link({
              value: "settings",
              label: "Settings",
              href: props.settingsHref,
              glyph: "settings"
            })
          ]
        : []),
      ...themeActions,
      ...(props.switchMenu
        ? [
            Action.Switch({
              value: "switch-account",
              label: props.switchMenu.label
            })
          ]
        : []),
      ...(props.menuItem
        ? [Action.Item({ value: "plugin-item", ...props.menuItem })]
        : []),
      ...(props.signOutHref
        ? [
            Action.Link({
              value: "sign-out",
              label: "Sign Out",
              href: props.signOutHref,
              glyph: "signOut"
            })
          ]
        : [])
    ],
    unauthenticated: () => [
      ...(props.signInHref
        ? [
            Action.Link({
              value: "sign-in",
              label: "Sign In",
              href: props.signInHref,
              glyph: "signIn"
            })
          ]
        : []),
      ...(props.signUpHref
        ? [
            Action.Link({
              value: "sign-up",
              label: "Sign Up",
              href: props.signUpHref,
              glyph: "signUp"
            })
          ]
        : []),
      ...themeActions
    ]
  }

  return [...links, ...builtInActions[mode]()]
}

const accountTrigger = Def.fragment((h, menu: MenuParts, pending: boolean) => {
  const { size, className, user } = h.props
  const iconOnly = size === "icon"
  const avatarProps = {
    ...(user && { user }),
    isPending: pending,
    ...(iconOnly &&
      user &&
      !user.image && {
        className:
          "overflow-visible *:flex *:size-full *:items-center *:justify-center *:rounded-full *:bg-muted after:pointer-events-none after:absolute after:inset-0 after:rounded-full after:border after:border-border after:mix-blend-darken dark:after:mix-blend-lighten"
      })
  }

  return menu
    .trigger({
      element: h.button.attrs({
        type: "button",
        "aria-label": "Account"
      })
    })
    .class(
      "inline-flex min-w-0 cursor-pointer items-center justify-center outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default",
      iconOnly
        ? "rounded-full"
        : "gap-1.5 rounded-lg border border-transparent bg-clip-padding px-2.5 py-2.5 text-sm font-normal whitespace-nowrap transition-all select-none hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
      className
    )
    .children(
      iconOnly || (!user && !pending)
        ? renderUserAvatar(h, avatarProps)
        : renderUserView(h, avatarProps),
      !iconOnly &&
        !user &&
        !pending &&
        h.span.class("grid flex-1 text-left text-sm/tight").children("Account"),
      !iconOnly && icon(h, { name: "chevrons", className: "ml-auto" })
    )
})

const themeControls = Def.fragment((h, menu: MenuParts, theme: UserTheme) => {
  const { themes, localization } =
    h.props.themePresentation ?? defaultThemePresentation
  const themeOptions = Array.map(themes, (value) => ({
    value,
    label: localization[value]
  }))
  const focused = themes.includes(theme) ? theme : themes[0]
  return menu
    .item({
      // Menu applies focus after emitting Highlighted.
      element: focused
        ? h.div.on("focus", Message.FocusedTheme({ theme: focused }))
        : h.div,
      value: "theme",
      closeOnClick: false
    })
    .class(menuItemClass)
    .children(
      icon(h, { name: "palette", className: "text-muted-foreground" }),
      h.span.children(localization.theme),
      ThemeTabs(h, {
        props: {
          value: theme,
          tabs: themeOptions,
          activateOnFocus: true
        },
        onEmit: {
          Selected: ({ value: selected }) =>
            Message.ChangedTheme({ theme: selected })
        },
        view: (tabs) =>
          tabs
            .root(h.div)
            .class("ml-auto flex flex-col")
            .children(
              tabs
                .list(h.div.attr("aria-label", localization.theme))
                .class(
                  "inline-flex h-6 items-center rounded-lg bg-muted p-0.75 text-muted-foreground"
                )
                .children(
                  ...Array.map(
                    themeOptions,
                    ({ value: choice, label: description }) =>
                      tabs
                        .tab({
                          element: h.button.ref(themeRefs[choice]).attrs({
                            type: "button",
                            "aria-label": description
                          }),
                          value: choice
                        })
                        .class(
                          "inline-flex size-5 cursor-pointer items-center justify-center rounded-md border border-transparent text-foreground/60 outline-none hover:text-foreground aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-sm focus-visible:ring-3 focus-visible:ring-ring/50 dark:text-muted-foreground dark:aria-selected:border-input dark:aria-selected:bg-input/30 dark:aria-selected:text-foreground"
                        )
                        .children(icon(h, { name: choice, className: "" }))
                  )
                )
            )
      })
    )
})

const switchMenu = Def.fragment(
  (h, options: typeof SwitchMenu.Type, parent?: MenuParts) => {
    const sessions = Redacted.value(options.sessions)
    const value = "switch-account"
    const disabled = options.pending || options.loading
    const add = "add:account"
    const current = "current:account"
    const sessionValue = (session: typeof AccountSession.Type) =>
      session.active ? current : session.sessionId
    const awaitingCurrent =
      parent && !options.error && Array.isReadonlyArrayEmpty(sessions)
    return Menu(h, {
      key: value,
      props: {
        open: options.open,
        // Nested pointer opens leave focus in the parent by default, so Escape
        // would dismiss the entire menu rather than just the account picker.
        ...(parent && { parentItem: value, openMethod: "keyboard" }),
        items: [
          ...(awaitingCurrent
            ? [{ value: current, label: h.props.user?.name ?? options.label }]
            : []),
          ...Array.map(sessions, (session) => ({
            value: sessionValue(session),
            label: session.name,
            disabled: disabled || (!parent && session.active)
          })),
          { value: add, label: options.addAccount, disabled }
        ],
        side: parent ? "right" : "bottom",
        align: "start",
        sideOffset: parent ? 0 : 4
      },
      onEmit: {
        RequestedOpen: () => Message.OpenedSwitcher(),
        RequestedClose: () => Message.ClosedSwitcher(),
        Picked: ({ value: sessionId }) =>
          sessionId === add || sessionId === current
            ? undefined
            : Message.PickedSession({ sessionId }),
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined
      },
      view: (menu) =>
        h.div.children(
          (parent
            ? parent.item({
                // Hover mode ignores mouse presses before the hover delay elapses.
                element: menu.submenuTrigger(
                  h.div.on("click", ({ pointerType }) =>
                    pointerType === "mouse" && !options.open
                      ? Message.OpenedSwitcher()
                      : undefined
                  )
                ),
                value,
                closeOnClick: false
              })
            : menu.trigger({ element: h.button.attr("type", "button") })
          )
            .class(menuItemClass, options.standalone && h.props.className)
            .children(
              icon(h, {
                name: "switchAccount",
                className: "text-muted-foreground"
              }),
              options.label,
              icon(h, { name: "next", className: "ml-auto" })
            ),
          menu
            .positioner(h.div.class("m-0 border-0 bg-transparent p-0"))
            .children(
              menu
                .popup(h.div)
                .class(
                  "max-h-(--available-height) min-w-48 max-w-[48svw] overflow-x-hidden overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-lg ring-1 ring-foreground/10 md:min-w-56"
                )
                .children(
                  options.loading &&
                    (parent
                      ? menu.item({
                          element: h.div.key(current),
                          value: current,
                          closeOnClick: false
                        })
                      : h.div
                    )
                      .class(menuItemClass)
                      .children(renderUserView(h, { isPending: true })),
                  ...Array.map(sessions, (session) =>
                    menu
                      .item({
                        element: h.div.key(sessionValue(session)),
                        value: sessionValue(session),
                        closeOnClick: !!parent
                      })
                      .class(menuItemClass)
                      .children(
                        UserView(h, {
                          key: session.sessionId,
                          props: { user: session }
                        }),
                        session.active &&
                          icon(h, { name: "check", className: "ml-auto" })
                      )
                  ),
                  options.error &&
                    h.p
                      .attr("role", "alert")
                      .class("p-1 text-sm text-destructive")
                      .children(options.error),
                  menu.separator(h.div).class("-mx-1 my-1 h-px bg-border"),
                  menu
                    .linkItem({
                      element: h.a.attr(
                        "href",
                        disabled ? undefined : options.href
                      ),
                      value: add
                    })
                    .class(menuItemClass)
                    .children(
                      icon(h, {
                        name: "add",
                        className: "text-muted-foreground"
                      }),
                      options.addAccount
                    )
                )
            )
        )
    })
  }
)

const accountPanel = Def.fragment(
  (h, menu: MenuParts, items: readonly (typeof Action.Type)[]) => {
    const { user } = h.props

    return menu
      .positioner(
        h.div.class("m-0 overflow-visible border-0 bg-transparent p-0")
      )
      .children(
        menu
          .popup(h.div)
          .class(
            "max-h-(--available-height) w-(--anchor-width) min-w-40 max-w-[48svw] origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 md:min-w-56"
          )
          .children(
            user &&
              h.div
                .class("px-1.5 py-1 text-sm font-normal text-muted-foreground")
                .children(UserView(h, { props: { user } })),
            user &&
              Array.some(items, ({ value }) => value !== "sign-out") &&
              menu.separator(h.div).class("-mx-1 my-1 h-px bg-border"),
            Array.flatMap(
              items,
              (item): View.Children<typeof Message.Type, never> => [
                item.value === "sign-out" &&
                  menu.separator(h.div).class("-mx-1 my-1 h-px bg-border"),
                Action.match(item, {
                  Switch: () =>
                    h.props.switchMenu &&
                    switchMenu(h, h.props.switchMenu, menu),
                  Theme: ({ theme }) => themeControls(h, menu, theme),
                  Item: ({ value, disabled, label, error }) =>
                    h.div.children(
                      menu
                        .item({
                          element: h.div.attr(
                            "aria-busy",
                            disabled ? "true" : undefined
                          ),
                          value,
                          closeOnClick: false
                        })
                        .class(menuItemClass)
                        .children(label),
                      error &&
                        h.p
                          .attr("role", "alert")
                          .class("text-sm text-destructive")
                          .children(error)
                    ),
                  Link: ({ href, value, label, glyph }) =>
                    menu
                      .linkItem({
                        element: h.a.attr("href", href),
                        value,
                        closeOnClick: true
                      })
                      .class(menuItemClass)
                      .children(
                        glyph &&
                          icon(h, {
                            name: glyph,
                            className: "text-muted-foreground"
                          }),
                        label
                      )
                })
              ]
            )
          )
      )
  }
)

export const UserButtonMenu = Def.make({
  init: () => ({ open: false, themeHighlightedByKeyboard: false }),
  update: {
    OpenedSwitcher: ($) => $.emit(ExtendedEvent.OpenedSwitcher()),

    ClosedSwitcher: ($) => $.emit(ExtendedEvent.ClosedSwitcher()),

    PickedSession: ($, { sessionId }) =>
      $.emit(ExtendedEvent.PickedSession({ sessionId })),

    PickedMenuItem: ($) => $.emit(MenuEvent.PickedMenuItem()),

    Opened: () => ({ open: true, themeHighlightedByKeyboard: false }),

    Closed: () => ({ open: false, themeHighlightedByKeyboard: false }),

    ChangedTheme: ($, { theme }) =>
      $.emit(UserButtonEvent.ThemeChanged({ theme })),

    HighlightedTheme: ($, { byKeyboard }) =>
      $.evolve({ themeHighlightedByKeyboard: byKeyboard }),

    FocusedTheme: ($, { theme }) =>
      $.model.themeHighlightedByKeyboard
        ? $.evolve({ themeHighlightedByKeyboard: false }).run(
            HtmlCommand.focus(themeRefs[theme], () =>
              Message.SettledThemeFocus()
            )
          )
        : $.model,

    SettledThemeFocus: ($) => $.model
  },
  view: (h, { open }) => {
    if (h.props.switchMenu?.standalone) {
      return switchMenu(h, h.props.switchMenu)
    }

    const { align, side, sideOffset, user, isPending, theme } = h.props
    const pending = !!isPending && !user
    const items = pending ? [] : actions(h.props)
    const disabled = Array.isReadonlyArrayEmpty(items)

    return Menu(h, {
      props: {
        open: open && !disabled,
        items: Array.map(items, (item) => ({
          value: item.value,
          label: item.label,
          ...(Action.is("Item")(item) && { disabled: item.disabled })
        })),
        disabled,
        align: align ?? "end",
        side: side ?? "bottom",
        sideOffset: sideOffset ?? 4
      },
      onEmit: {
        RequestedOpen: () => Message.Opened(),
        RequestedClose: () => Message.Closed(),
        Picked: ({ value }) =>
          value === "plugin-item" ? Message.PickedMenuItem() : undefined,
        Highlighted: ({ value, reason }) =>
          theme
            ? Message.HighlightedTheme({
                byKeyboard: value === "theme" && reason === "keyboard"
              })
            : undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined
      },
      view: (menu) =>
        h.div
          .class("inline-flex")
          .children(
            accountTrigger(h, menu, pending),
            accountPanel(h, menu, items)
          )
    })
  }
})

export const UserButtonWithMenuItem = Html.component({
  name: "UserButtonWithMenuItem",
  props: menuProps,
  model: Schema.Null,
  message: MenuEvent,
  events: MenuEvent
}).make({
  init: () => null,
  update: ($, event) => $.emit(event),
  view: (h) =>
    UserButtonMenu(h, {
      props: h.props,
      onEmit: {
        ThemeChanged: ({ theme }) => MenuEvent.ThemeChanged({ theme }),
        PickedMenuItem: () => MenuEvent.PickedMenuItem(),
        OpenedSwitcher: () => undefined,
        ClosedSwitcher: () => undefined,
        PickedSession: () => undefined
      }
    })
})

export const UserButton = Html.component({
  name: "UserButton",
  props: UserButtonPropsSchema,
  model: Schema.Null,
  message: UserButtonEvent,
  events: UserButtonEvent
}).make({
  init: () => null,
  update: ($, event) => $.emit(event),
  view: (h) =>
    UserButtonWithMenuItem(h, {
      props: h.props,
      onEmit: {
        ThemeChanged: ({ theme }) => UserButtonEvent.ThemeChanged({ theme }),
        PickedMenuItem: () => undefined
      }
    })
})
