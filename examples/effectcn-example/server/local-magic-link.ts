import { startLocalSmtp } from "../tests/fixtures/local-smtp/inbox.ts"
import type { FixtureMagicLinkDelivery } from "./fixture-magic-link.ts"

export function createLocalMagicLink(origin: () => string) {
  let delivering = false
  let unread: string | undefined
  return {
    receive: async (message: FixtureMagicLinkDelivery) => {
      if (message.email !== "magic-link@example.test" || delivering)
        throw new Error("Unavailable local fixture mailbox")
      delivering = true
      try {
        const inbox = await startLocalSmtp(undefined, message.email)
        try {
          await inbox.receive(message)
          unread = await inbox.readLink(origin())
        } finally {
          await inbox.close()
        }
      } finally {
        delivering = false
      }
    },
    takeLink: () => {
      const link = unread
      unread = undefined
      return link
    }
  }
}
