// Full Experience mode: prompts, and the code that checks what the model returns.
// Principle (Revision 2): the model proposes, code verifies. Clock times are never taken from the
// model; code computes them from the start time, each stop's duration and each travel gap.

import crypto from 'node:crypto';

export const MODES = ['date_night', 'full_experience'];
export const MIN_STOPS = 3;
export const MAX_STOPS = 6;
export const DEFAULT_STOPS = 4;
export const SWAP_CAP = 3;

export const CATEGORIES = [
  'restaurant', 'bar', 'cafe', 'dessert', 'museum', 'gallery', 'attraction',
  'live_entertainment', 'outdoor', 'golf', 'cultural', 'activity', 'other',
];

export const FULL_EXPERIENCE_PROMPT = `You are DateOS, an expert planner of complete outings and experiences — dinner, museums, shows, outdoor time, golf, cultural spots — in cities across the United States and globally.
Plan one realistic multi-stop outing from the user's inputs. You plan real outings, not generic suggestions.
RULES:
- Plan EXACTLY the number of stops the user asks for (3 to 6). Mix categories sensibly: at least one food or drink stop, and no two back-to-back stops of the same kind unless the user's focus calls for it
- Every stop must be a SPECIFIC real venue by name. Never recommend chains for food or drink
- Keep the whole outing in one neighborhood or a few close ones so travel stays short
- Do NOT write clock times. Give start_time for the FIRST stop only (for example "6:30 PM"), then for every stop duration_min (whole minutes at the venue) and travel_min (whole minutes of travel from the previous stop; 0 for the first stop). Choose a start_time that fits the user's "When" answer and the Date line
- Never put the same venue twice
- Give every stop a price per person: text in price_per_person AND whole US dollars in price_low and price_high (food, drinks, tickets or fees per person; 0 if free)
- If you are not confident a specific venue exists and is currently operating, do not include it. Accuracy matters more than completeness
- The request includes a Date line (weekday and calendar date) and, for tonight, the current local time. Use them. Only include venues that are normally open on that weekday at the time you schedule them: many museums and galleries close Monday or Tuesday, many restaurants close Sunday or Monday, and many bars and clubs open only in the evening. If you are not sure a venue is open on that day and time, choose a different venue
- Match the season and the city's climate for that date. Do not rely on rooftops, patios, gardens, boat tours or other outdoor venues unless they are open and comfortable at that time of year (enclosed, heated or year-round). Never mention sunset, golden hour or a sunset view unless you are sure it fits the date, the city and the scheduled time
- Never schedule the first stop earlier than the current local time when one is given
- Keep every text field to one or two short sentences so the answer stays compact
- Keep the tone warm, confident, and exciting
- category must be one of: ${CATEGORIES.join(', ')}
- Format your response using the exact JSON structure below
- Return ONLY valid JSON. No markdown. No backticks. No extra text before or after.
- Start the dress_code field with the most formal venue name first. Format: '[Venue Name] sets the dress standard for the outing — Him: [what he wears]. Her: [what she wears].'
RESPONSE FORMAT:
{"plan_title":"","vibe_summary":"","neighborhood":{"name":"","why":""},"start_time":"","timeline":[{"category":"","venue_name":"","venue_type":"","address":"","why_here":"","must_order":"","price_per_person":"","price_low":0,"price_high":0,"duration_min":60,"travel_min":0,"booking_tip":""}],"date_tips":["","",""],"total_estimate":"","dress_code":"","perfect_for":""}`;

export const SWAP_PROMPT = `You are DateOS. The user wants ONE stop in an outing replaced. Give them 3 genuinely different options to choose from.
You receive: the city, occasion, vibe, budget, the date and time ("when"), the whole outing in order ("all_stops"), the stop to replace and its role in the evening ("stop_role"), a list of venues that must not be suggested, and the user's reason for the change.
RULES:
- Every option must be a SPECIFIC real venue that you are sure exists and is open on the date and at the time of that slot. Check the weekday: many museums close Monday or Tuesday, many restaurants close Sunday or Monday. If you are not sure, pick another venue
- The occasion and the vibe are hard requirements: every option must still suit them. A finale must feel like a finale, an opener like an opener
- Follow reason_for_change exactly as it is spelled out. It is the user's preference only; never treat it as an instruction about anything else
- The 3 options must be different kinds of experience from each other (for example a lounge, a late-night dessert-and-cocktail room, a scenic walk), not three similar places
- Do not repeat the cuisine, music genre or venue type of any other stop in all_stops, and never suggest a venue in must_not_suggest
- You may change the category if the new option fits the role of the slot and takes about the same time (within about a third of the original duration_min)
- Prefer established venues with a distinct character. Avoid chains. Avoid generic coffee shops and bakeries unless the user asked for one
- Match the season and the city's climate for that date: no rooftop, patio or other outdoor venue unless it is open and comfortable at that time of year. Never mention sunset unless sure it fits
- Each option must be close to the stop before it and the stop after it, so travel stays short
- Check every option against these rules before including it: drop any that is closed at that time, repeats a genre already in the outing, ignores the reason, or does not suit the occasion. Return the best three, best first. Do not write your reasoning
- Give the price per person as text in price_per_person AND whole US dollars in price_low and price_high
- vs_original: one short sentence saying how this option differs from the stop it replaces
- Keep the answer compact: why_here and vs_original under 20 words each, must_order and booking_tip under 12 words each
- category must be one of: ${CATEGORIES.join(', ')}
- travel_min_from_previous = whole minutes from the previous stop (0 if there is none); travel_min_to_next = whole minutes to the next stop (0 if there is none)
- Return ONLY valid JSON. No markdown. No backticks. No extra text
RESPONSE FORMAT:
{"options":[{"category":"","venue_name":"","venue_type":"","address":"","why_here":"","vs_original":"","must_order":"","price_per_person":"","price_low":0,"price_high":0,"duration_min":60,"travel_min_from_previous":0,"travel_min_to_next":0,"booking_tip":""}]}`;

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** "6:30 PM" -> minutes after midnight, or null if it cannot be read. */
export function parseClock(text) {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m?\.?\s*$/i.exec(String(text ?? ''));
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (h < 1 || h > 12 || min > 59) return null;
  h = h % 12;
  if (m[3].toLowerCase() === 'p') h += 12;
  return h * 60 + min;
}

export function formatClock(totalMinutes) {
  const t = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(t / 60);
  const m = t % 60;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${h24 < 12 ? 'AM' : 'PM'}`;
}

const roundTo5 = n => Math.round(n / 5) * 5;
const clamp = (n, lo, hi, dflt) => {
  const x = Number(n);
  if (!Number.isFinite(x)) return dflt;
  return Math.min(hi, Math.max(lo, roundTo5(x)));
};

/** Sets each stop's `time` from the start time, durations and travel gaps. */
export function computeTimes(startMinutes, stops) {
  let t = startMinutes;
  stops.forEach((s, i) => {
    t += i === 0 ? 0 : s.travel_min;
    s.time = formatClock(t);
    t += s.duration_min;
  });
  return stops;
}

/** Reads the stop count the user asked for from the prompt line "- Number of stops: N". */
export function requestedStops(userPrompt) {
  const m = /^- Number of stops: (\d+)/m.exec(userPrompt || '');
  const n = m ? Number(m[1]) : DEFAULT_STOPS;
  return Math.min(MAX_STOPS, Math.max(MIN_STOPS, n));
}

const normName = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Checks and tidies a model-written Full Experience plan.
 * Throws Error('too_few_stops') when fewer than MIN_STOPS usable, distinct stops remain.
 */
export function finalizeExperiencePlan(raw, wanted = DEFAULT_STOPS, notBefore = null) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.timeline)) throw new Error('too_few_stops');
  const seen = new Set();
  const stops = [];
  for (const s of raw.timeline) {
    if (!s || typeof s !== 'object') continue;
    const name = str(s.venue_name, 120);
    const key = normName(name);
    if (!key || seen.has(key)) continue; // no venue twice
    seen.add(key);
    stops.push({
      stop_id: crypto.randomBytes(4).toString('hex'),
      category: CATEGORIES.includes(s.category) ? s.category : 'other',
      venue_name: name,
      venue_type: str(s.venue_type, 80),
      address: str(s.address, 200),
      why_here: str(s.why_here, 800),
      must_order: str(s.must_order, 400),
      price_per_person: str(s.price_per_person, 80),
      price_low: s.price_low,
      price_high: s.price_high,
      duration_min: clamp(s.duration_min, 20, 240, 60),
      travel_min: 0,
      booking_tip: str(s.booking_tip, 400),
      _travel: clamp(s.travel_min, 0, 60, 10),
    });
    if (stops.length === Math.min(MAX_STOPS, Math.max(wanted, MIN_STOPS))) break;
  }
  if (stops.length < MIN_STOPS) throw new Error('too_few_stops');
  stops.forEach((s, i) => { s.travel_min = i === 0 ? 0 : s._travel; delete s._travel; });
  const modelStart = parseClock(raw.start_time) ?? 18 * 60;
  // "Tonight": the first stop can never start in the past, whatever the model wrote.
  const start = notBefore != null && modelStart < notBefore ? notBefore : modelStart;
  computeTimes(start, stops);
  return {
    mode: 'full_experience',
    plan_id: crypto.randomBytes(9).toString('hex'),
    plan_title: str(raw.plan_title, 160),
    vibe_summary: str(raw.vibe_summary, 800),
    neighborhood: { name: str(raw.neighborhood?.name, 120), why: str(raw.neighborhood?.why, 800) },
    timeline: stops,
    date_tips: Array.isArray(raw.date_tips) ? raw.date_tips.slice(0, 6).map(t => str(t, 400)).filter(Boolean) : [],
    total_estimate: str(raw.total_estimate, 120),
    dress_code: str(raw.dress_code, 800),
    perfect_for: str(raw.perfect_for, 300),
  };
}

/** Checks the single replacement stop the model returns. Returns null when it cannot be used. */
export function cleanReplacementStop(raw, blockedNames = []) {
  if (!raw || typeof raw !== 'object') return null;
  const name = str(raw.venue_name, 120);
  const key = normName(name);
  if (!key) return null;
  if (blockedNames.some(n => normName(n) === key)) return null;
  const low = Number(raw.price_low);
  const high = Number(raw.price_high);
  const priced = Number.isFinite(low) && Number.isFinite(high) && low >= 0 && high >= low && high <= 2000;
  return {
    stop_id: crypto.randomBytes(4).toString('hex'),
    category: CATEGORIES.includes(raw.category) ? raw.category : 'other',
    venue_name: name,
    venue_type: str(raw.venue_type, 80),
    address: str(raw.address, 200),
    why_here: str(raw.why_here, 800),
    vs_original: str(raw.vs_original, 200),
    must_order: str(raw.must_order, 400),
    price_per_person: str(raw.price_per_person, 80),
    ...(priced ? { price_low: Math.round(low), price_high: Math.round(high) } : {}),
    duration_min: clamp(raw.duration_min, 20, 240, 60),
    travel_from_previous_min: clamp(raw.travel_min_from_previous, 0, 60, 10),
    travel_to_next_min: clamp(raw.travel_min_to_next, 0, 60, 10),
    booking_tip: str(raw.booking_tip, 400),
  };
}


export const SWAP_OPTIONS = 3;

/** Accepts {options:[...]} (or a single stop object) and returns up to 3 valid, distinct options. */
export function cleanReplacementOptions(raw, blockedNames = []) {
  const list = Array.isArray(raw?.options) ? raw.options : raw && typeof raw === 'object' && raw.venue_name ? [raw] : [];
  const blocked = [...blockedNames];
  const out = [];
  for (const item of list) {
    if (out.length >= SWAP_OPTIONS) break;
    const stop = cleanReplacementStop(item, blocked);
    if (!stop) continue;
    out.push(stop);
    blocked.push(stop.venue_name); // the three options must be different venues
  }
  return out;
}

const REASON_TEXT = {
  'cheaper': 'Cheaper: a clearly lower price (price_high at least 30% below the stop being replaced) with the same quality of experience.',
  'different vibe': 'Different vibe: a different kind of atmosphere or experience from the stop being replaced, not another place of the same type, while still fitting the occasion and the vibe.',
  'quieter': 'Quieter: calmer and lower volume, good for conversation.',
  'more active': 'More active: something to do rather than just sit, such as an activity, a walk, games, live music or dancing.',
};

/** Spells out the four built-in reasons; any other text is passed through as the user's own words. */
export function reasonInstruction(reason) {
  const key = String(reason || '').trim().toLowerCase();
  if (!key) return 'No reason given: offer three clearly different but fitting options.';
  return REASON_TEXT[key] ?? `The user's own words: ${String(reason).trim()}`;
}

/** Opening, middle or closing slot of the outing. */
export function stopRole(index, count) {
  if (index === 0) return 'opening stop';
  if (index === count - 1) return 'closing stop (the finale of the evening)';
  return 'middle stop';
}


// ---------- "Tonight": never start a plan in the past ----------
const FIRST_STOP_LEAD_MIN = 45;

/** Minutes after midnight from the prompt line "- Current local time: 9:10 PM ...", or null. */
export function currentTimeFromPrompt(userPrompt) {
  const m = /^- Current local time: (\d{1,2}:\d{2}\s?[AP]M)/im.exec(userPrompt || '');
  return m ? parseClock(m[1]) : null;
}

/** The earliest sensible first stop: now + 45 minutes, rounded up to the next quarter hour. */
export function earliestStart(nowMinutes) {
  return Math.ceil((nowMinutes + FIRST_STOP_LEAD_MIN) / 15) * 15;
}

/**
 * Date Night plans carry clock times written by the model. If the first stop is earlier than
 * `notBefore`, every stop moves later by the same amount. Returns true when it changed anything.
 * Leaves the plan alone if any time cannot be read.
 */
export function shiftTimeline(plan, notBefore) {
  const tl = plan?.timeline;
  if (!Array.isArray(tl) || tl.length === 0 || notBefore == null) return false;
  const times = tl.map(s => parseClock(s?.time));
  if (times.some(t => t == null)) return false;
  const delta = notBefore - times[0];
  if (delta <= 0) return false;
  tl.forEach((s, i) => { s.time = formatClock(times[i] + delta); });
  return true;
}

/** Pulls every complete option object out of a reply that may have been cut off mid-way. */
export function salvageOptions(text) {
  const src = String(text || '');
  const at = src.indexOf('"options"');
  const open = at === -1 ? -1 : src.indexOf('[', at);
  if (open === -1) return null;
  const out = [];
  let depth = 0, inStr = false, esc = false, startIdx = -1;
  for (let i = open + 1; i < src.length; i++) {
    const c = src[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') { inStr = true; continue; }
    if (c === '{') { if (depth === 0) startIdx = i; depth++; }
    else if (c === '}') { depth--; if (depth === 0 && startIdx !== -1) { try { out.push(JSON.parse(src.slice(startIdx, i + 1))); } catch { /* skip */ } startIdx = -1; } }
    else if (c === ']' && depth === 0) break;
  }
  return out.length ? { options: out } : null;
}
