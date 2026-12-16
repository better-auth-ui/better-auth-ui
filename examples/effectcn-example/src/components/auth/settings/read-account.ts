import { ReadAccountSettings } from "@better-auth-ui/effect-ui"
import { Array, Match, Redacted } from "effect"
import { Command } from "effect/ui"
import { Account, Message } from "./shared-definition"

export const readAccount = () =>
  ReadAccountSettings.make().pipe(
    Command.map((result) =>
      Message.SettledRead({
        account: Match.value(result).pipe(
          Match.tagsExhaustive({
            Loaded: ({ profile, sessions }) =>
              Account.Available({
                snapshot: Redacted.make({
                  profile,
                  sessions: Array.map(
                    sessions,
                    ({ sessionId, active, name, email, image }) => ({
                      sessionId,
                      active,
                      name,
                      email,
                      image,
                      ...(active &&
                        email === profile.email && {
                          username: profile.username,
                          ...(profile.displayUsername !== undefined && {
                            displayUsername: profile.displayUsername
                          })
                        })
                    })
                  )
                })
              }),
            SignedOut: () => Account.SignedOut(),
            Unavailable: () => Account.Unavailable()
          })
        )
      })
    )
  )
