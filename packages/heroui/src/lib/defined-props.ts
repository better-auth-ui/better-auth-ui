/** `T` without `undefined` in its property values. */
export type DefinedProps<T> = {
  [K in keyof T]?: Exclude<T[K], undefined>
}

function isDefined<TValue>(value: TValue): value is Exclude<TValue, undefined> {
  return value !== undefined
}

/**
 * Copy the own props of `props` whose value is not `undefined`.
 *
 * HeroUI and React Aria props reject an explicit `undefined` under
 * `exactOptionalPropertyTypes`. React treats a missing prop and an
 * `undefined` prop the same way, so dropping the key keeps the output.
 */
export function definedProps<T extends object>(props: T): DefinedProps<T> {
  const result: DefinedProps<T> = {}

  for (const key in props) {
    if (Object.hasOwn(props, key)) {
      const value = props[key]

      if (isDefined(value)) result[key] = value
    }
  }

  return result
}
