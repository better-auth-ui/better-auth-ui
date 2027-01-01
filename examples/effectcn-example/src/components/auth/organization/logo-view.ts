import { Array, Option, Redacted } from "effect"
import { Menu } from "effect/ui/kit"
import { Html } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { organizationLogoImage } from "./logo-image"
import { logoMimeTypes } from "./logo-upload"
import { Def, Message, type ProfileModel } from "./profile-definition"
import type { OrganizationProfileData } from "./profile-commands"
import { organizationIcon } from "./presentation"

export const logoPicker = Html.ref("OrganizationLogoPicker", "input")
export const profileButtonClass =
  "h-7 rounded-[8px] px-2.5 text-[0.8rem] disabled:cursor-not-allowed disabled:opacity-50"
const menuItemClass =
  "cursor-default rounded-md px-2 py-1.5 text-sm outline-none data-disabled:opacity-50 data-highlighted:bg-accent data-highlighted:text-accent-foreground"

const logoMenu = Def.fragment(
  (
    h,
    {
      open,
      pending,
      hasLogo
    }: {
      readonly open: boolean
      readonly pending: boolean
      readonly hasLogo: boolean
    }
  ) =>
    Menu(h, {
      key: "logo-menu",
      props: {
        open,
        disabled: pending,
        align: "start",
        sideOffset: 4,
        items: [
          { value: "upload", label: "Upload logo" },
          { value: "delete", label: "Delete logo", disabled: !hasLogo }
        ]
      },
      onEmit: {
        RequestedOpen: () => Message.OpenedLogoMenu(),
        RequestedClose: () => Message.DismissedLogoMenu(),
        Picked: ({ value }) =>
          value === "upload"
            ? Message.RequestedLogoPicker()
            : Message.DeletedLogo(),
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined
      },
      view: (menu) =>
        h.div.class("inline-flex").children(
          menu
            .trigger({ element: h.button.attr("type", "button") })
            .class(
              buttonVariants({
                size: "sm",
                variant: "secondary",
                class: profileButtonClass
              })
            )
            .children("Change logo"),
          menu
            .positioner(h.div.class("m-0 border-0 bg-transparent p-0"))
            .children(
              menu
                .popup(h.div)
                .class(
                  "min-w-36 rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10"
                )
                .children(
                  menu
                    .item({ element: h.div, value: "upload" })
                    .class(menuItemClass)
                    .children("Upload logo"),
                  menu
                    .item({ element: h.div, value: "delete" })
                    .class(menuItemClass, "text-destructive")
                    .children("Delete logo")
                )
            )
        )
    })
)

const avatar = Def.fragment(
  (h, profile: OrganizationProfileData) =>
    organizationLogoImage(h, profile, "size-12 rounded-full") ||
    h.span
      .class(
        "grid size-12 shrink-0 place-items-center rounded-full border bg-muted text-muted-foreground"
      )
      .children(organizationIcon(h, "briefcase"))
)

export const logoControls = Def.fragment(
  (h, profile: OrganizationProfileData, model: ProfileModel) => {
    const pending = model.operation !== null
    return h.div.class("flex flex-col gap-1").children(
      h.p.class("text-sm leading-none font-medium").children("Logo"),
      h.div.class("flex items-center gap-4").children(
        profile.canUpdate
          ? h.button
              .attrs({ type: "button", "aria-label": "Upload logo" })
              .class(
                buttonVariants({
                  variant: "ghost",
                  size: "icon",
                  class: "size-auto rounded-full p-0"
                })
              )
              .disabled(pending)
              .on("click", Message.RequestedLogoPicker())
              .children(avatar(h, profile))
          : avatar(h, profile),
        profile.canUpdate &&
          logoMenu(h, {
            open: model.logoMenuOpen,
            pending,
            hasLogo: profile.logo !== null
          }),
        profile.canUpdate &&
          h.input
            .key(`logo-file-${model.pickerRevision}`)
            .ref(logoPicker)
            .attrs({
              type: "file",
              "aria-label": "Organization logo file",
              tabindex: "-1",
              accept: logoMimeTypes.join(",")
            })
            .class("sr-only")
            .disabled(pending)
            .on("change", ({ files }) =>
              Option.map(Array.head(files), (file) =>
                Message.SelectedLogo({ file: Redacted.make(file) })
              ).pipe(Option.getOrUndefined)
            )
      )
    )
  }
)
