// Keeps the model's numeric stop prices only when they are usable.
// If a stop's numbers are missing or silly, both are removed so the plan falls back to its text price.

const MAX_PRICE = 2000; // whole US dollars per person at one stop

export function cleanStopPrices(plan) {
  if (!plan || !Array.isArray(plan.timeline)) return plan;
  for (const stop of plan.timeline) {
    if (!stop || typeof stop !== 'object') continue;
    const low = Number(stop.price_low);
    const high = Number(stop.price_high);
    const ok = Number.isFinite(low) && Number.isFinite(high) && low >= 0 && high >= low && high <= MAX_PRICE;
    if (ok) {
      stop.price_low = Math.round(low);
      stop.price_high = Math.round(high);
    } else {
      delete stop.price_low;
      delete stop.price_high;
    }
  }
  return plan;
}
