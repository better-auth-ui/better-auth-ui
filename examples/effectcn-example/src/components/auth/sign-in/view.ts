import { localization } from "@better-auth-ui/effect-ui"
import { Option } from "effect"
import { card, cardContent, cardHeader, cardTitle } from "../../ui/card"
import { credentials } from "./credentials"
import {
  type SignInCopy,
  Phase,
  SignInDefinition,
  type SignInPresentation
} from "./definition"
import { providerSection } from "./methods"
import { nova } from "./styles"

const accountFooter = SignInDefinition.fragment(
  (h, enabled: boolean, copy: SignInCopy) => {
    const { exampleLayout } = h.props
    const maybeRecoveryHref = enabled
      ? Option.fromUndefinedOr(h.props.recoveryHref)
      : Option.none()
    const maybeSignUpHref = enabled
      ? Option.fromUndefinedOr(h.props.signUpHref)
      : Option.none()
    const recoveryHref = Option.getOrUndefined(maybeRecoveryHref)
    const signUpHref = Option.getOrUndefined(maybeSignUpHref)

    return h.div.class("flex flex-col gap-3 items-center w-full mt-4").children(
      h.a
        .attrs({
          href: recoveryHref,
          role: "link",
          "aria-disabled": recoveryHref ? undefined : "true",
          tabindex: exampleLayout && !recoveryHref ? "-1" : undefined
        })
        .class(
          "self-center text-sm underline-offset-4 hover:underline",
          exampleLayout && !recoveryHref && "pointer-events-none"
        )
        .children(copy.forgotPasswordLink),
      h.p
        .attr("data-slot", "field-description")
        .class(nova.description)
        .children(
          copy.needToCreateAnAccount,
          " ",
          h.a
            .attrs({
              href: signUpHref,
              role: "link",
              "aria-disabled": signUpHref ? undefined : "true",
              tabindex: exampleLayout && !signUpHref ? "-1" : undefined
            })
            .class(
              "underline underline-offset-4",
              exampleLayout && !signUpHref && "pointer-events-none"
            )
            .children(copy.signUp)
        )
    )
  }
)

export const signInView = (presentation: SignInPresentation) =>
  SignInDefinition.view((h, model) => {
    const copy = presentation.localization?.auth ?? localization.auth
    const showAccountLayout = h.props.exampleLayout || h.props.previewLayout

    return card(h, { className: "w-full max-w-sm" }).children(
      cardHeader(h).children(cardTitle(h).children(copy.signIn)),
      cardContent(h).children(
        h.div
          .class("flex flex-col gap-6")
          .children(
            credentials(h, model, presentation),
            ...(showAccountLayout && h.props.githubEnabled !== false
              ? providerSection(h, copy)
              : [])
          ),
        presentation.passwordEnabled !== false &&
          (showAccountLayout || h.props.accountFooter) &&
          accountFooter(h, Phase.is("Editing")(model.phase), copy)
      )
    )
  })
