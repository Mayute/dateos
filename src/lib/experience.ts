import type { DatePlan, TimelineStop } from '../types'

// Pure helpers for Full Experience plans: clock arithmetic and the edits (remove, move, replace).
// Clock times are always computed from the start time, durations and travel gaps, never typed in.

export const SWAP_CAP = 3
/** Used for travel gaps the app cannot know yet (after the user reorders or removes stops). */
export const DEFAULT_TRAVEL_MIN = 15
export const MIN_STOPS_AFTER_REMOVE = 2

export function parseClock(text: string): number | null {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m?\.?\s*$/i.exec(text ?? '')
  if (!m) return null
  let h = Number(m[1])
  const min = m[2] ? Number(m[2]) : 0
  if (h < 1 || h > 12 || min > 59) return null
  h = h % 12
  if (m[3].toLowerCase() === 'p') h += 12
  return h * 60 + min
}

export function formatClock(totalMinutes: number): string {
  const t = ((Math.round(totalMinutes) % 1440) + 1440) % 1440
  const h24 = Math.floor(t / 60)
  const m = t % 60
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  return `${h12}:${String(m).padStart(2, '0')} ${h24 < 12 ? 'AM' : 'PM'}`
}

export function isExperience(plan: DatePlan): boolean {
  return plan.mode === 'full_experience'
}

/** Recomputes every stop's `time`. The first stop keeps its start time. */
export function retime(stops: TimelineStop[], startMinutes?: number): TimelineStop[] {
  const start = startMinutes ?? parseClock(stops[0]?.time ?? '') ?? 18 * 60
  let t = start
  return stops.map((s, i) => {
    t += i === 0 ? 0 : s.travelMin ?? DEFAULT_TRAVEL_MIN
    const out = { ...s, time: formatClock(t), travelMin: i === 0 ? 0 : s.travelMin ?? DEFAULT_TRAVEL_MIN }
    t += s.durationMin ?? 60
    return out
  })
}

/** Minutes the last stop ends at, relative to the plan's start (for "later stops shift" notes). */
export function endMinutes(stops: TimelineStop[]): number {
  const start = parseClock(stops[0]?.time ?? '') ?? 18 * 60
  let t = start
  stops.forEach((s, i) => {
    t += i === 0 ? 0 : s.travelMin ?? DEFAULT_TRAVEL_MIN
    t += s.durationMin ?? 60
  })
  return t - start
}

export function removeStop(plan: DatePlan, index: number): DatePlan {
  if (plan.timeline.length <= MIN_STOPS_AFTER_REMOVE || index < 0 || index >= plan.timeline.length) return plan
  const start = parseClock(plan.timeline[0].time)
  const next = plan.timeline.filter((_, i) => i !== index).map(s => ({ ...s }))
  // The stop that now follows a different neighbor has an unknown travel gap.
  if (index > 0 && index < next.length) next[index] = { ...next[index], travelMin: DEFAULT_TRAVEL_MIN }
  const timeline = retime(next, start ?? undefined)
  const numeric = timeline.every(s => typeof s.priceLow === 'number')
  const out: DatePlan = { ...plan, timeline }
  if (numeric) out.schemaVersion = 2
  return out
}

export function moveStop(plan: DatePlan, index: number, direction: -1 | 1): DatePlan {
  const to = index + direction
  if (to < 0 || to >= plan.timeline.length) return plan
  const start = parseClock(plan.timeline[0].time)
  const next = plan.timeline.map(s => ({ ...s }))
  ;[next[index], next[to]] = [next[to], next[index]]
  // Both swapped stops and the one after them have new neighbors, so their travel gaps are unknown.
  for (const i of [index, to, Math.max(index, to) + 1]) {
    if (i > 0 && i < next.length) next[i] = { ...next[i], travelMin: DEFAULT_TRAVEL_MIN }
  }
  return { ...plan, timeline: retime(next, start ?? undefined) }
}

export type Replacement = {
  stop: {
    stop_id: string
    category: string
    venue_name: string
    venue_type: string
    address: string
    why_here: string
    vs_original?: string
    must_order: string
    price_per_person: string
    price_low?: number
    price_high?: number
    duration_min: number
    travel_from_previous_min: number
    travel_to_next_min: number
    booking_tip: string
  }
}

/** Puts a server-approved replacement into the plan and recomputes the clock. Other stops keep their content. */
export function applyReplacement(plan: DatePlan, index: number, r: Replacement['stop']): DatePlan {
  const start = parseClock(plan.timeline[0].time)
  const next = plan.timeline.map(s => ({ ...s }))
  const hasNumbers = typeof r.price_low === 'number' && typeof r.price_high === 'number'
  const fresh: TimelineStop = {
    id: r.stop_id,
    category: r.category,
    time: next[index].time,
    venueName: r.venue_name,
    venueType: r.venue_type,
    address: r.address,
    whyHere: r.why_here,
    mustOrder: r.must_order,
    pricePerPerson: r.price_per_person,
    bookingTip: r.booking_tip,
    durationMin: r.duration_min,
    travelMin: index === 0 ? 0 : r.travel_from_previous_min,
    ...(hasNumbers ? { priceLow: r.price_low, priceHigh: r.price_high } : {}),
  }
  next[index] = fresh
  if (index + 1 < next.length) next[index + 1] = { ...next[index + 1], travelMin: r.travel_to_next_min }
  const timeline = retime(next, start ?? undefined)
  const numeric = timeline.every(s => typeof s.priceLow === 'number')
  const out: DatePlan = { ...plan, timeline }
  if (numeric) out.schemaVersion = 2
  else delete out.schemaVersion
  return out
}
