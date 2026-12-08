import assert from "node:assert/strict"
import { test } from "node:test"

import { countApplyViolations } from "./apply"

void test("countApplyViolations accepts theme tokens, opacity modifiers and CSS variables", () => {
  const css = `
      body { @apply bg-background text-foreground/80 max-w-(--breakpoint-xl); }
      .link { @apply text-white/10 hover:underline md:px-4; }
    `
  assert.deepEqual(countApplyViolations([css]), {
    applyArbitraryValues: 0,
    applyRawColors: 0
  })
})

void test("countApplyViolations counts arbitrary values and raw colors behind variants and markers", () => {
  const css = `
      .card {
        @apply rounded-[2rem] text-gray-500 hover:bg-slate-950/50 !border-red-500;
        @apply [&>svg]:size-4 bg-[#fff] shadow-[0_1px_rgb(0,0,0)];
      }
    `
  assert.deepEqual(countApplyViolations([css]), {
    applyArbitraryValues: 4,
    applyRawColors: 4
  })
})

void test("countApplyViolations ignores classes outside @apply and in comments", () => {
  const css = `/* @apply text-gray-500; */ .x { color: red; } .p-\\[3px\\] { padding: 3px; }`
  assert.deepEqual(countApplyViolations([css]), {
    applyArbitraryValues: 0,
    applyRawColors: 0
  })
})
