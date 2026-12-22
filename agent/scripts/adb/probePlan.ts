import { isDeepStrictEqual } from 'node:util'
import plan from './probes.json' with { type: 'json' }

// Keep the original 01–50 samples and 51–55 holdouts at their existing paths.
const legacy = { ...plan, chars: Array.from(plan.chars).slice(0, 50).join('') }
const prefix = Array.from(legacy.chars).length
export const glyphProbes = Array.from(plan.chars, (ch, i) => ({
  n: i + 1 + (i < prefix ? 0 : plan.checks.length),
  ch,
  text: plan.template.replaceAll('X', ch),
}))
export const holdouts = plan.checks.map((text, i) => ({ n: prefix + 1 + i, ch: '', text }))
export const probeCount = glyphProbes.length + holdouts.length
export const fileName = (n: number) => String(n).padStart(2, '0') + '.png'
export const isLegacyPlan = (value: unknown) => isDeepStrictEqual(value, legacy)
export const supportedPlan = (value: unknown) => isDeepStrictEqual(value, plan) || isLegacyPlan(value)
