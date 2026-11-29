import { describe, expect, it } from "vitest"
import {
  getHeroUISelection,
  getHeroUISortDescriptor,
  getTanStackRowSelection,
  getTanStackSorting
} from "../src/components/auth/table-bridge"

describe("HeroUI table bridge", () => {
  it("round trips the primary sort descriptor", () => {
    const sorting = [{ desc: true, id: "createdAt" }]
    const descriptor = getHeroUISortDescriptor(sorting)

    expect(descriptor).toStrictEqual({
      column: "createdAt",
      direction: "descending"
    })
    if (!descriptor) {
      throw new Error("Expected a HeroUI sort descriptor")
    }
    expect(getTanStackSorting(descriptor)).toStrictEqual(sorting)
  })

  it("honors HeroUI direction changes without dropping secondary sorts", () => {
    expect(
      getTanStackSorting({ column: "name", direction: "descending" }, [
        { id: "createdAt", desc: true },
        { id: "name", desc: false }
      ])
    ).toStrictEqual([
      { id: "name", desc: true },
      { id: "createdAt", desc: true }
    ])
  })

  it("converts explicit and all-row selection", () => {
    expect(
      getHeroUISelection({
        first: true,
        ignored: false
      } as unknown as Parameters<typeof getHeroUISelection>[0])
    ).toStrictEqual(new Set(["first"]))
    expect(
      getTanStackRowSelection(new Set(["second"]), ["first", "second"])
    ).toStrictEqual({ second: true })
    expect(getTanStackRowSelection("all", ["first", "second"])).toStrictEqual({
      first: true,
      second: true
    })
  })
})
