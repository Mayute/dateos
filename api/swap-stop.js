import { admin, getAuthedUser } from './_lib/auth.js';
import { SWAP_PROMPT, SWAP_CAP, cleanReplacementOptions, reasonInstruction, stopRole, salvageOptions } from './_lib/experience.js';

// POST /api/swap-stop
// Replaces ONE stop of a Full Experience plan. Free for the user, capped at SWAP_CAP per plan.
// The cap lives in the plan_swaps table (one row per generated plan), so it cannot be
// bypassed from the browser, and a plan id the server never issued is refused.

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const MODEL_TIMEOUT_MS = 45000;
const num = v => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : null);

function cleanContext(c) {
  if (!c || typeof c !== 'object' || !Array.isArray(c.stops)) return null;
  if (c.stops.length < 2 || c.stops.length > 6) return null;
  const stops = c.stops.map(s => ({
    id: str(s?.id, 40),
    category: str(s?.category, 30),
    venueName: str(s?.venueName, 120),
    venueType: str(s?.venueType, 80),
    address: str(s?.address, 200),
    time: str(s?.time, 20),
    durationMin: num(s?.durationMin),
    priceLow: num(s?.priceLow),
    priceHigh: num(s?.priceHigh),
  }));
  if (stops.some(s => !s.id || !s.venueName)) return null;
  const rejected = Array.isArray(c.rejected) ? c.rejected.slice(0, 18).map(n => str(n, 120)).filter(Boolean) : [];
  return {
    city: str(c.city, 100),
    occasion: str(c.occasion, 60),
    vibe: str(c.vibe, 100),
    budget: str(c.budget, 40),
    when: str(c.when, 400),
    stops,
    rejected,
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const authed = await getAuthedUser(req);
  if (!authed) return res.status(401).json({ error: 'Please sign in to replace a stop.', code: 'AUTH' });

  let counted = null; // { planId, before } once a swap has been spent, so a failure can give it back

  try {
    const planId = str(req.body?.planId, 64);
    const stopId = str(req.body?.stopId, 40);
    const reason = str(req.body?.reason, 200);
    const ctx = cleanContext(req.body?.context);
    if (!planId || !stopId || !ctx) return res.status(400).json({ error: 'Missing or invalid request.' });

    const idx = ctx.stops.findIndex(s => s.id === stopId);
    if (idx === -1) return res.status(400).json({ error: 'That stop is not in this plan.' });

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'ANTHROPIC_API_KEY is not configured on the server.' });

    // ---- Spend one swap BEFORE calling the model ----
    const { data: row, error: rowErr } = await admin
      .from('plan_swaps')
      .select('used')
      .eq('plan_id', planId)
      .eq('owner_email', authed.email)
      .maybeSingle();
    if (rowErr) throw rowErr;
    if (!row) return res.status(404).json({ error: 'This plan cannot be edited.', code: 'NO_PLAN' });
    const usedBefore = row.used;
    if (usedBefore >= SWAP_CAP) {
      return res.status(429).json({ error: `You've used all ${SWAP_CAP} replacements for this plan.`, code: 'SWAP_LIMIT', swapsLeft: 0 });
    }
    const { data: bumped, error: bumpErr } = await admin
      .from('plan_swaps')
      .update({ used: usedBefore + 1 })
      .eq('plan_id', planId)
      .eq('owner_email', authed.email)
      .eq('used', usedBefore)
      .select('used')
      .maybeSingle();
    if (bumpErr) throw bumpErr;
    if (!bumped) return res.status(409).json({ error: 'Another replacement is in progress. Please try again.' });
    counted = { planId, before: usedBefore, email: authed.email };

    const target = ctx.stops[idx];
    const others = ctx.stops.filter((_, i) => i !== idx);
    const othersHigh = others.reduce((sum, s) => sum + (s.priceHigh ?? 0), 0);
    const userContent = JSON.stringify({
      city: ctx.city,
      occasion: ctx.occasion,
      vibe: ctx.vibe,
      budget_per_person: ctx.budget,
      when: ctx.when || 'not given',
      other_stops_cost_high_per_person: othersHigh,
      all_stops: ctx.stops.map((s, i) => ({ position: i + 1, category: s.category, venue_type: s.venueType, venue_name: s.venueName, time: s.time })),
      stop_to_replace: target,
      stop_role: stopRole(idx, ctx.stops.length),
      previous_stop: idx > 0 ? ctx.stops[idx - 1] : null,
      next_stop: idx < ctx.stops.length - 1 ? ctx.stops[idx + 1] : null,
      must_not_suggest: [...ctx.stops.map(s => s.venueName), ...ctx.rejected],
      reason_for_change: reasonInstruction(reason),
    });

    // Our own timeout is shorter than the function limit, so a slow model call is given back
    // (the replacement is returned) instead of the platform killing the function mid-way.
    const startedAt = Date.now();
    let response;
    try {
      response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        signal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
        body: JSON.stringify({
          model: 'claude-sonnet-5',
          max_tokens: 2400,
          // Sonnet 5 thinks by default and thinking tokens count against max_tokens; replace needs plain JSON, fast.
          thinking: { type: 'disabled' },
          system: SWAP_PROMPT,
          messages: [{ role: 'user', content: userContent }],
        }),
      });
    } catch (e) {
      console.error('Swap model call failed:', e?.name, e?.message, 'after', Date.now() - startedAt, 'ms');
      await giveBack(counted);
      const slow = e?.name === 'TimeoutError' || e?.name === 'AbortError';
      return res.status(slow ? 504 : 502).json({ error: slow ? 'That took too long. Nothing was used. Please try again.' : 'Could not find an alternative right now. Please try again.' });
    }
    if (!response.ok) {
      console.error('Anthropic API error (swap):', response.status, await response.text());
      await giveBack(counted);
      return res.status(502).json({ error: 'Could not find an alternative right now. Please try again.' });
    }

    const apiData = await response.json();
    const rawContent = apiData.content?.find(b => b.type === 'text')?.text;
    let parsed = null;
    try {
      parsed = JSON.parse((rawContent ?? '').replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim());
    } catch {
      parsed = salvageOptions(rawContent); // a reply cut off at the token limit still yields its complete options
    }

    const options = cleanReplacementOptions(parsed, [...ctx.stops.map(s => s.venueName), ...ctx.rejected]);
    console.log('swap result', { ms: Date.now() - startedAt, stop_reason: apiData.stop_reason, out_tokens: apiData.usage?.output_tokens, blocks: apiData.content?.map(b => b.type), options: options.length });
    if (options.length === 0) {
      console.error('Swap response failed checks:', apiData.stop_reason, JSON.stringify(apiData.usage), rawContent);
      await giveBack(counted);
      return res.status(502).json({ error: 'Could not find a good alternative. Please try again.' });
    }

    // `stop` (the best option) is kept so an older cached page still works.
    return res.json({ options, stop: options[0], swapsLeft: SWAP_CAP - (usedBefore + 1) });
  } catch (err) {
    console.error('Swap error:', err);
    await giveBack(counted);
    return res.status(500).json({ error: 'Internal server error. Please try again.' });
  }
}

// A failed attempt does not use up one of the user's replacements.
async function giveBack(counted) {
  if (!counted) return;
  try {
    await admin
      .from('plan_swaps')
      .update({ used: counted.before })
      .eq('plan_id', counted.planId)
      .eq('owner_email', counted.email)
      .eq('used', counted.before + 1);
  } catch (e) {
    console.error('Swap give-back failed:', e);
  }
}
