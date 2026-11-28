import type { DatePlan } from '../types'

export type PlanTotals = {
  perPersonLow: number
  perPersonHigh: number
  forTwoLow: number
  forTwoHigh: number
}

/**
 * Adds up the numeric per-stop prices. Returns null unless EVERY stop has numbers,
 * so older plans (and plans where the model skipped a number) keep showing their text total.
 * The total is always derived from the stops, never stored, so the two cannot disagree.
 */
export function computeTotals(plan: DatePlan): PlanTotals | null {
  const stops = plan.timeline ?? []
  if (stops.length === 0) return null
  let low = 0
  let high = 0
  for (const s of stops) {
    if (typeof s.priceLow !== 'number' || typeof s.priceHigh !== 'number') return null
    low += s.priceLow
    high += s.priceHigh
  }
  return { perPersonLow: low, perPersonHigh: high, forTwoLow: low * 2, forTwoHigh: high * 2 }
}

export function formatRange(low: number, high: number): string {
  return low === high ? `$${low}` : `$${low}–$${high}`
}

/** The text shown in the "Estimated total" card. */
export function totalLabel(plan: DatePlan): string {
  const t = computeTotals(plan)
  return t ? formatRange(t.perPersonLow, t.perPersonHigh) : plan.totalCostEstimate
}

/** Second line under the total, or null when there are no numbers. */
export function forTwoLabel(plan: DatePlan): string | null {
  const t = computeTotals(plan)
  return t ? `${formatRange(t.forTwoLow, t.forTwoHigh)} for two` : null
}
