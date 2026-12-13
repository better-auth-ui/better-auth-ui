import { apiKey } from "@better-auth/api-key"
import { passkey } from "@better-auth/passkey"
import type { BetterAuthOptions } from "better-auth"
import {
  emailOTP,
  magicLink,
  multiSession,
  organization,
  twoFactor,
  username
} from "better-auth/plugins"
import { Effect } from "effect"
import nodemailer from "nodemailer"
import { renderMagicLinkEmail } from "../src/components/auth/email/magic-link.ts"
import { renderOtpEmail } from "../src/components/auth/email/otp.ts"
import { renderResetPasswordEmail } from "../src/components/auth/email/reset-password.ts"

const appName = "Better Auth UI"
const expiresIn = 300
const expirationMinutes = expiresIn / 60

const otpSubjects = {
  "sign-in": "Your sign-in code",
  "email-verification": "Verify your email",
  "forget-password": "Reset your password",
  "change-email": "Confirm your new email"
}

type SendMail = (message: {
  from: string
  to: string
  subject: string
  text: string
  html: string
}) => Promise<unknown>

function smtp(env: NodeJS.ProcessEnv): SendMail {
  const user = env["SMTP_USER"]
  const transport = nodemailer.createTransport({
    host: env["SMTP_HOST"] ?? "127.0.0.1",
    port: Number(env["SMTP_PORT"] ?? "1025"),
    secure: false,
    ...(user && { auth: { user, pass: env["SMTP_PASSWORD"] ?? "" } })
  })
  return (message) => transport.sendMail(message)
}

export function neonOptions(
  env: NodeJS.ProcessEnv,
  send: SendMail = smtp(env)
) {
  const from = env["MAIL_FROM"] ?? "Better Auth UI <noreply@localhost>"
  const clientId = env["GITHUB_CLIENT_ID"]
  const clientSecret = env["GITHUB_CLIENT_SECRET"]
  const branding = { appName, poweredBy: true }

  async function sendCode({
    email,
    otp,
    subject
  }: {
    email: string
    otp: string
    subject: string
  }) {
    const html = await Effect.runPromise(
      renderOtpEmail({
        ...branding,
        email,
        verificationCode: otp,
        expirationMinutes
      })
    )
    await send({
      from,
      to: email,
      subject,
      text: `Your code is ${otp}. It expires in ${String(expirationMinutes)} minutes.`,
      html
    })
  }

  return {
    emailAndPassword: {
      enabled: true,
      sendResetPassword: async ({
        user,
        url
      }: {
        user: { email: string }
        url: string
      }) => {
        const html = await Effect.runPromise(
          renderResetPasswordEmail({ ...branding, email: user.email, url })
        )
        await send({
          from,
          to: user.email,
          subject: "Reset your password",
          text: `Click the link to reset your password: ${url}`,
          html
        })
      }
    },
    plugins: pluginList(),
    session: { cookieCache: { enabled: false, maxAge: 300 } },
    user: { deleteUser: { enabled: true } },
    ...(clientId &&
      clientSecret && {
        socialProviders: { github: { clientId, clientSecret } }
      })
  } satisfies BetterAuthOptions

  function pluginList(): NonNullable<BetterAuthOptions["plugins"]> {
    return [
      multiSession(),
      twoFactor({
        issuer: appName,
        otpOptions: {
          sendOTP: ({ user, otp }) =>
            sendCode({
              email: user.email,
              otp,
              subject: otpSubjects["sign-in"]
            })
        }
      }),
      emailOTP({
        expiresIn,
        disableSignUp: true,
        overrideDefaultEmailVerification: true,
        changeEmail: { enabled: true },
        sendVerificationOTP: ({ email, otp, type }) =>
          sendCode({ email, otp, subject: otpSubjects[type] })
      }),
      passkey(),
      username(),
      apiKey([
        { configId: "default", references: "user" },
        { configId: "organization", references: "organization" }
      ]),
      organization({ teams: { enabled: true } }),
      magicLink({
        expiresIn,
        sendMagicLink: async ({ email, url }) => {
          const html = await Effect.runPromise(
            renderMagicLinkEmail({ ...branding, email, url, expirationMinutes })
          )
          await send({
            from,
            to: email,
            subject: "Sign in to Better Auth UI",
            text: `Sign in with this link (expires in ${String(expirationMinutes)} minutes): ${url}`,
            html
          })
        }
      })
    ]
  }
}
