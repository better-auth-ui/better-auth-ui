export function usernameAvailability({
  current,
  check,
  render
}: {
  readonly current: string
  readonly check: (username: string) => Promise<boolean | undefined>
  readonly render: (available: boolean | undefined) => void
}) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let revision = 0
  const dispose = () => {
    revision++
    clearTimeout(timer)
  }
  return {
    dispose,
    edit(value: string) {
      dispose()
      render(undefined)
      const username = value.trim()
      if (!username || username === current) return
      const requested = revision
      timer = setTimeout(() => {
        void check(username)
          .catch(() => undefined)
          .then((result) => {
            if (revision === requested) render(result)
          })
      }, 500)
    }
  }
}
