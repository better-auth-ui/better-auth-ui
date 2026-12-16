import { resolveInputType, type AdditionalField } from "@better-auth-ui/core"
import { Redacted } from "effect"
import { buttonVariants } from "#ui/button"
import { Def, Message, button, formMessage, type Model } from "./definition"
import { adminFields, fieldDefaults, Inspector, type Config } from "./runtime"
import { inputClass } from "./presentation"

export function actionViews(config: Config) {
  const l = config.localization
  const field = Def.fragment(
    (
      h,
      name: string,
      label: string,
      type: string,
      value?: string,
      disabled?: boolean
    ) =>
      h.label.class("grid gap-1 text-sm").children(
        label,
        h.input
          .attr("name", name)
          .class(inputClass)
          .attr("type", type)
          .attr("value", value ?? "")
          .disabled(disabled ?? false)
      )
  )
  const extraField = Def.fragment(
    (h, spec: AdditionalField, value: string, disabled: boolean) => {
      const kind = resolveInputType(spec)
      const name = `additional.${spec.name}`
      const attrs = {
        name,
        required: spec.required ? "" : undefined,
        disabled: disabled || spec.readOnly ? "" : undefined,
        placeholder: spec.placeholder
      }
      const control = () => {
        if (kind === "textarea") return h.textarea.attrs(attrs).value(value)
        if (kind === "select" || kind === "combobox")
          return h.select.attrs(attrs).children(
            h.option.attr("value", "").children(""),
            ...(spec.options ?? []).map((o) =>
              h.option
                .attr("value", o.value)
                .selected(value === o.value)
                .children(o.label)
            )
          )
        if (kind === "checkbox" || kind === "switch")
          return h.input
            .attrs(attrs)
            .attr("type", "checkbox")
            .attr("value", "on")
            .checked(value === "true")
        const types = {
          input: "text",
          slider: "range",
          hidden: "hidden",
          number: "number",
          date: "date",
          datetime: "datetime-local"
        } as const
        let formatted = value
        if (kind === "date") formatted = value.slice(0, 10)
        if (kind === "datetime") formatted = value.slice(0, 16)
        return h.input.attrs({
          ...attrs,
          type: types[kind],
          value: formatted,
          min: spec.min?.toString(),
          max: spec.max?.toString(),
          step: spec.step?.toString()
        })
      }
      return h.label
        .key(spec.name)
        .class(kind === "hidden" ? "hidden" : "grid gap-1")
        .children(spec.label, spec.prefix, control(), spec.suffix)
    }
  )
  const labels = {
    create: l.createUser,
    profile: l.saveChanges,
    password: l.setPassword,
    ban: l.banUser,
    unban: l.unbanUser,
    remove: l.deleteUser,
    impersonate: l.impersonateUser,
    revokeAll: l.revokeAllSessions,
    revoke: l.revoke
  }
  const actionForm = Def.fragment(
    (h, m: typeof Model.Type, action: keyof typeof labels) => {
      const create = action === "create"
      const pending = create ? m.create === "pending" : m.pending
      const error = create ? m.create === "failed" : m.error
      const detail =
        !create && Inspector.is("Ready")(m.detail)
          ? Redacted.value(m.detail.detail)
          : null
      const u = detail?.user
      const access = detail?.access
      const defaults = detail?.additional ?? fieldDefaults(config)
      const profile = action === "profile"
      const cancel = () => {
        if (create) return Message.CancelledCreate()
        return profile ? Message.Closed() : Message.CancelledAction()
      }
      return h.form
        .id(h.id(profile ? "profile-form" : "action-form"))
        .class(profile ? "grid gap-5 md:grid-cols-2" : "grid gap-3")
        .on("submit", ({ entries }) => formMessage(entries, action))
        .children(
          (create || profile) &&
            field(
              h,
              "name",
              l.name,
              "text",
              u?.name,
              !create && !access?.update
            ),
          (create || profile) &&
            field(
              h,
              "email",
              l.email,
              "email",
              u?.email,
              !create && !access?.email
            ),
          (create || profile) &&
            h.label.children(
              h.input
                .attr("role", "switch")
                .attr("aria-label", l.emailVerified)
                .class(
                  "h-4 w-7 appearance-none rounded-full bg-input before:block before:size-3 before:translate-x-0.5 before:translate-y-0.5 before:rounded-full before:bg-white checked:bg-primary checked:before:translate-x-3"
                )
                .attr("name", "verified")
                .attr("type", "checkbox")
                .checked(u?.emailVerified ?? false)
                .disabled(!create && !access?.email),
              l.emailVerified
            ),
          (profile ||
            (create && "canSetRole" in m.page && m.page.canSetRole)) &&
            h.fieldset.class("flex flex-wrap items-center gap-3").children(
              h.legend.children(l.role),
              ...config.roles.map((role) =>
                h.label.key(role).children(
                  h.input
                    .attr(
                      "type",
                      config.allowMultipleRoles ? "checkbox" : "radio"
                    )
                    .disabled(profile && !access?.role)
                    .attr("name", "role")
                    .attr("value", role)
                    .checked(
                      (u?.role ?? config.defaultRole).split(",").includes(role)
                    ),
                  role
                )
              )
            ),
          ...(create || profile
            ? adminFields(config).map((spec) =>
                extraField(
                  h,
                  spec,
                  defaults[spec.name] ?? "",
                  pending || (!create && !access?.update)
                )
              )
            : []),
          (create || action === "password") &&
            field(h, "password", l.password, "password"),
          action === "ban" && field(h, "reason", l.banReason, "text"),
          action === "ban" && field(h, "days", l.banDuration, "number"),
          error &&
            h.p
              .attr("role", "alert")
              .children("The action could not be completed."),
          !profile && button(h, l.cancel, cancel(), pending),
          !profile &&
            h.button
              .class(buttonVariants({}))
              .attr("type", "submit")
              .disabled(pending)
              .children(labels[action])
        )
    }
  )

  return { actionForm, labels }
}
