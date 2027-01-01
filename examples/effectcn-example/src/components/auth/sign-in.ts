import { oneTapSubscription } from "./one-tap"
import { phoneNumberLocalization } from "@better-auth-ui/core/plugins/phone-number"
import { localization, usernameLocalization } from "@better-auth-ui/effect-ui"
import {
  submitEmail,
  submitUsernameOrEmail,
  type SubmitSignIn
} from "./sign-in/commands"
import {
  SignInMessage,
  SignInDefinition,
  SignInEvent,
  type SignInPresentation,
  type UsernameCopy
} from "./sign-in/definition"
import { signInInit } from "./sign-in/init"
import { signInUpdate } from "./sign-in/update"
import { signInView } from "./sign-in/view"

export { signInFromSettings } from "./sign-in-with-username"
export { SignInEvent, SignInMessage, SignInProps } from "./sign-in/definition"

function createSignIn<R>(
  submit: SubmitSignIn<R>,
  usernameCopy?: UsernameCopy,
  captcha?: SignInPresentation["captcha"]
) {
  return SignInDefinition.make({
    init: signInInit,
    subscriptions: () => [
      oneTapSubscription<typeof SignInMessage.Type>({
        rejected: SignInMessage.OneTapRejected,
        view: "signIn",
        signedIn: SignInMessage.ConfirmedOneTap()
      })
    ],
    update: signInUpdate({
      submit,
      usernameEnabled: usernameCopy !== undefined,
      signedIn: SignInEvent.SignedIn()
    }),
    view: signInView({
      captcha,
      usernameCopy,
      phoneLabel: localization.auth.continueWith.replace(
        "{{provider}}",
        phoneNumberLocalization.phoneNumber
      )
    })
  })
}

export const signInWithCaptcha = (
  captcha: NonNullable<SignInPresentation["captcha"]>
) => createSignIn(submitEmail, undefined, captcha)

export const SignIn = createSignIn(submitEmail)

export const SignInWithUsername = createSignIn(
  submitUsernameOrEmail,
  usernameLocalization
)
