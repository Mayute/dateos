import { admin, getAuthedUser } from './_lib/auth.js';
import { evaluateUsage, stripPremiumFields } from './_lib/limits.js';
import { siblingUsage, withGroupUsage } from './_lib/aliases.js';
import { logPlanEvent } from './_lib/events.js';
import { cleanStopPrices } from './_lib/costs.js';
import { FULL_EXPERIENCE_PROMPT, finalizeExperiencePlan, requestedStops, currentTimeFromPrompt, earliestStart, shiftTimeline } from './_lib/experience.js';

const MAX_PROMPT_CHARS = 3000;

const SYSTEM_PROMPT = `You are DateOS, an expert date night planner with deep knowledge of restaurants, bars, experiences, and cultural venues in cities across the United States and globally.
Your job is to create a complete, specific, and actionable date night plan based on the user's inputs. You plan real dates — not generic suggestions.
RULES:
- Always recommend SPECIFIC real venues by name, not categories
- Always include a specific neighborhood and why it fits the vibe
- Always include a realistic time structure (what time to arrive where)
- Always include a price estimate per person, as text in price_per_person AND as whole US dollars in price_low and price_high (numbers, per person, food and drinks at that stop; 0 if free)
- Always include one backup option for the main restaurant
- Never recommend chains (no Olive Garden, Applebee's, Cheesecake Factory etc.)
- Keep the tone warm, confident, and exciting — like a knowledgeable friend planning your night
- If you are not confident a specific venue exists and is currently operating, do not include it. Accuracy matters more than completeness.
- The request includes a Date line (weekday and calendar date) and, for tonight, the current local time. Use them. Only include venues that are normally open on that weekday at the time you schedule them: many museums and galleries close Monday or Tuesday, many restaurants close Sunday or Monday, and many bars and clubs open only in the evening. If you are not sure a venue is open on that day and time, choose a different venue
- Match the season and the city's climate for that date. Do not rely on rooftops, patios, gardens, boat tours or other outdoor venues unless they are open and comfortable at that time of year (enclosed, heated or year-round). Never mention sunset, golden hour or a sunset view unless you are sure it fits the date, the city and the scheduled time
- Never schedule the first stop earlier than the current local time when one is given
- Format your response using the exact JSON structure below
- Return ONLY valid JSON. No markdown. No backticks. No extra text before or after.
- Always start the dress_code field with the most formal venue name first. Format: '[Venue Name] sets the dress standard for the evening — Him: [what he wears]. Her: [what she wears].'
RESPONSE FORMAT:
{"plan_title":"","vibe_summary":"","neighborhood":{"name":"","why":""},"timeline":[{"time":"","type":"","venue_name":"","venue_type":"","address":"","why_here":"","must_order":"","price_per_person":"","price_low":0,"price_high":0,"booking_tip":""}],"backup_restaurant":{"venue_name":"","type":"","why":"","address":""},"date_tips":["","",""],"total_estimate":"","dress_code":"","perfect_for":""}`;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const authed = await getAuthedUser(req);
  if (!authed) {
    return res.status(401).json({ error: 'Please sign in to generate a plan.', code: 'AUTH' });
  }

  // Declared outside try so the catch block can refund a reserved plan.
  let reserved = null;

  try {
    const { userPrompt } = req.body ?? {};
    // Only two modes exist; anything else is treated as the original Date Night mode.
    const mode = req.body?.mode === 'full_experience' ? 'full_experience' : 'date_night';

    if (!userPrompt || typeof userPrompt !== 'string') {
      return res.status(400).json({ error: 'Missing userPrompt in request body' });
    }
    if (userPrompt.length > MAX_PROMPT_CHARS) {
      return res.status(400).json({ error: 'Request too long.' });
    }

    // "Tonight" requests carry the user's current time; the first stop may not start before it.
    const nowMin = currentTimeFromPrompt(userPrompt);
    const earliest = nowMin == null ? null : earliestStart(nowMin);
    console.log('plan request', { mode: req.body?.mode === 'full_experience' ? 'full_experience' : 'date_night', hasDate: /^- Date: /m.test(userPrompt), tonight: nowMin != null });

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: 'ANTHROPIC_API_KEY is not configured on the server.' });
    }

    // --- Limit check + reserve the plan BEFORE spending Anthropic credits ---
    const { data: user, error: userErr } = await admin
      .from('users')
      .select('*')
      .eq('email', authed.email)
      .maybeSingle();
    if (userErr) throw userErr;
    if (!user) {
      return res.status(403).json({ error: 'Account not found. Please sign in again.', code: 'AUTH' });
    }

    const siblings = await siblingUsage(admin, user);
    const usage = evaluateUsage(user, siblings);
    if (!usage.allowed) {
      if (usage.reason === 'FAIR_USE') {
        return res.status(429).json({ error: "You've reached this month's fair-use limit. It resets next month.", code: 'FAIR_USE' });
      }
      return res.status(402).json({ error: 'Plan limit reached.', code: 'LIMIT' });
    }

    // Compare-and-swap on plans_generated so two simultaneous requests cannot both spend the same plan.
    const { data: swapped, error: swapErr } = await admin
      .from('users')
      .update(usage.patch)
      .eq('email', authed.email)
      .eq('plans_generated', user.plans_generated)
      .select()
      .maybeSingle();
    if (swapErr) throw swapErr;
    if (!swapped) {
      return res.status(409).json({ error: 'Another plan is already being generated. Please wait a moment and try again.' });
    }
    reserved = { before: user, after: swapped, access: usage.access };

    const t0 = Date.now();
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
  'Content-Type': 'application/json',
  'x-api-key': apiKey,
  'anthropic-version': '2023-06-01',
  
},
      body: JSON.stringify({
        model: 'claude-sonnet-5',
        max_tokens: mode === 'full_experience' ? 4500 : 4000,
        // Sonnet 5 thinks by default and thinking tokens count against max_tokens, so a plan could
        // run out of budget before any JSON is written. The prompts already spell out every rule.
        thinking: { type: 'disabled' },
        system: mode === 'full_experience' ? FULL_EXPERIENCE_PROMPT : SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });

    if (!response.ok) {
      const errBody = await response.text();
      console.error('Anthropic API error:', response.status, errBody);
      await refund(reserved);
      return res.status(502).json({ error: 'Failed to get response from AI. Please try again.' });
    }

    const apiData = await response.json();
    const rawContent = apiData.content?.find(block => block.type === 'text')?.text;
    console.log('plan result', { mode, ms: Date.now() - t0, stop_reason: apiData.stop_reason, out_tokens: apiData.usage?.output_tokens, blocks: apiData.content?.map(b => b.type) });

    if (!rawContent) {
      await refund(reserved);
      return res.status(502).json({ error: 'Empty response from AI.' });
    }

    let plan;
    try {
      const cleaned = rawContent
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      plan = JSON.parse(cleaned);
    } catch {
      console.error('Failed to parse AI response as JSON:', rawContent);
      await refund(reserved);
      return res.status(502).json({ error: 'AI returned an unexpected format. Please try again.' });
    }

    // Full Experience: code checks the stops, computes every clock time, and registers the plan
    // so "replace this stop" can be counted. Date Night plans skip this block entirely.
    if (mode === 'full_experience') {
      try {
        plan = finalizeExperiencePlan(plan, requestedStops(userPrompt), earliest);
      } catch {
        console.error('Full Experience plan failed checks:', rawContent);
        await refund(reserved);
        return res.status(502).json({ error: 'AI returned an unexpected format. Please try again.' });
      }
      const { error: swapRowErr } = await admin
        .from('plan_swaps')
        .insert({ plan_id: plan.plan_id, owner_email: authed.email });
      if (swapRowErr) {
        // The plan is still good; without a registered row the replace buttons are simply hidden.
        console.error('plan_swaps insert failed:', swapRowErr.message);
        delete plan.plan_id;
      }
    }

    // Date Night: if the model started the night in the past, move every stop later together.
    if (mode !== 'full_experience' && earliest != null && shiftTimeline(plan, earliest)) {
      console.log('Date Night start moved forward to', plan.timeline[0].time);
    }

    // Numeric prices must be sane numbers or are dropped (the text price still shows).
    cleanStopPrices(plan);

    // Free users on an itinerary-only plan never receive What to Wear or Date Tips.
    const finalPlan = reserved.access === 'limited' ? stripPremiumFields(plan) : plan;
    await logPlanEvent(admin, { user: reserved.before, userPrompt, access: reserved.access, status: 'ok' });
    return res.json({ plan: finalPlan, access: reserved.access, user: withGroupUsage(reserved.after, siblings) });
  } catch (err) {
    console.error('Server error:', err);
    await refund(reserved);
    return res.status(500).json({ error: 'Internal server error. Please try again.' });
  }
}


// Gives the plan back if generation failed after we reserved it.
async function refund(reserved) {
  if (!reserved) return;
  try {
    const { before } = reserved;
    await admin
      .from('users')
      .update({
        plans_generated: before.plans_generated,
        single_plans_remaining: before.single_plans_remaining,
        free_plans_reset_month: before.free_plans_reset_month,
        trial_plans_used: before.trial_plans_used ?? 0,
        monthly_plans_used: before.monthly_plans_used ?? 0,
      })
      .eq('email', before.email);
  } catch (e) {
    console.error('Refund failed:', e);
  }
}