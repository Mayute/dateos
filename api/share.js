import crypto from 'node:crypto';
import { admin, getAuthedUser } from './_lib/auth.js';

// Public, read-only share links for plans.
//   GET    /api/share?id=<id>    anyone can read a live link
//   GET    /api/share?mine=1     signed-in owner lists their own links
//   POST   /api/share            signed-in user publishes a plan, returns { id, expiresAt }
//   PATCH  /api/share?id=<id>    the owner renews a link for another 90 days
//   DELETE /api/share?id=<id>    the owner switches a link off
// A missing, switched-off, expired or malformed id all return the same 404, so nothing can be probed.

const ID_RE = /^[A-Za-z0-9]{10}$/;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const MAX_NEW_PER_DAY = 60;
const MAX_ACTIVE = 200;
const LIFETIME_DAYS = 90;
const MAX_PRICE = 2000;

const expiryFromNow = () => new Date(Date.now() + LIFETIME_DAYS * 24 * 60 * 60 * 1000).toISOString();

// Rejection sampling: bytes 248..255 are skipped so every character is equally likely.
function newId() {
  let id = '';
  while (id.length < 10) {
    for (const b of crypto.randomBytes(16)) {
      if (b < 248 && id.length < 10) id += ALPHABET[b % 62];
    }
  }
  return id;
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const mins = (v, max) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n) : null;
};
const price = v => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= MAX_PRICE ? Math.round(n) : null;
};

// Only known plan fields are kept, each with a length cap, so a share link can never carry
// anything except an ordinary plan. When the plan format gains new fields, add them here.
function cleanPlan(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  const timeline = Array.isArray(p.timeline)
    ? p.timeline.slice(0, 8).map(s => {
        const low = price(s?.priceLow);
        const high = price(s?.priceHigh);
        const stop = {
          time: str(s?.time, 40),
          venueName: str(s?.venueName, 120),
          venueType: str(s?.venueType, 80),
          address: str(s?.address, 200),
          whyHere: str(s?.whyHere, 800),
          mustOrder: str(s?.mustOrder, 400),
          pricePerPerson: str(s?.pricePerPerson, 80),
          bookingTip: str(s?.bookingTip, 400),
        };
        // Full Experience extras (category, how long, travel from the previous stop).
        const cat = str(s?.category, 30);
        if (cat) stop.category = cat;
        const dur = mins(s?.durationMin, 240);
        const trv = mins(s?.travelMin, 60);
        if (dur !== null) stop.durationMin = dur;
        if (trv !== null) stop.travelMin = trv;
        if (low !== null && high !== null && high >= low) {
          stop.priceLow = low;
          stop.priceHigh = high;
        }
        return stop;
      })
    : [];
  if (timeline.length === 0 || !timeline.some(s => s.venueName)) return null;
  const numeric = timeline.every(s => typeof s.priceLow === 'number');
  return {
    title: str(p.title, 160),
    vibeSummary: str(p.vibeSummary, 800),
    neighborhood: {
      name: str(p.neighborhood?.name, 120),
      whyThisNeighborhood: str(p.neighborhood?.whyThisNeighborhood, 800),
    },
    timeline,
    backupOption: {
      venueName: str(p.backupOption?.venueName, 120),
      venueType: str(p.backupOption?.venueType, 80),
      address: str(p.backupOption?.address, 200),
      whyItWorks: str(p.backupOption?.whyItWorks, 800),
    },
    dateTips: Array.isArray(p.dateTips) ? p.dateTips.slice(0, 6).map(t => str(t, 400)).filter(Boolean) : [],
    totalCostEstimate: str(p.totalCostEstimate, 120),
    dressCode: str(p.dressCode, 800),
    ...(p.mode === 'full_experience' ? { mode: 'full_experience' } : {}),
    ...(numeric ? { schemaVersion: 2 } : {}),
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  // ---- Public read of one link ----
  if (req.method === 'GET' && !req.query?.mine) {
    const id = String(req.query?.id ?? '');
    if (!ID_RE.test(id)) return res.status(404).json({ error: 'Plan not found.' });

    const { data, error } = await admin
      .from('shared_plans')
      .select('plan, city, occasion')
      .eq('id', id)
      .eq('revoked', false)
      .gt('expires_at', new Date().toISOString())
      .maybeSingle();
    if (error) {
      console.error('Share read error:', error);
      return res.status(500).json({ error: 'Could not load this plan.' });
    }
    if (!data) return res.status(404).json({ error: 'This plan is no longer available.' });
    return res.json({ plan: data.plan, city: data.city ?? '', occasion: data.occasion ?? '' });
  }

  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(req.method)) {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const authed = await getAuthedUser(req);
  if (!authed) return res.status(401).json({ error: 'Please sign in to share a plan.', code: 'AUTH' });

  try {
    // ---- Owner lists their own links ----
    if (req.method === 'GET') {
      const { data, error } = await admin
        .from('shared_plans')
        .select('id, title, city, occasion, created_at, expires_at')
        .eq('owner_email', authed.email)
        .eq('revoked', false)
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      const now = Date.now();
      return res.json({
        links: (data ?? []).map(r => ({
          id: r.id,
          title: r.title ?? '',
          city: r.city ?? '',
          occasion: r.occasion ?? '',
          createdAt: r.created_at,
          expiresAt: r.expires_at,
          expired: new Date(r.expires_at).getTime() <= now,
        })),
      });
    }

    // ---- Owner switches a link off ----
    if (req.method === 'DELETE') {
      const id = String(req.query?.id ?? '');
      if (!ID_RE.test(id)) return res.status(404).json({ error: 'Plan not found.' });
      const { error } = await admin
        .from('shared_plans')
        .update({ revoked: true })
        .eq('id', id)
        .eq('owner_email', authed.email);
      if (error) throw error;
      return res.json({ ok: true });
    }

    // ---- Owner renews a link ----
    if (req.method === 'PATCH') {
      const id = String(req.query?.id ?? '');
      if (!ID_RE.test(id)) return res.status(404).json({ error: 'Plan not found.' });
      const expiresAt = expiryFromNow();
      const { data, error } = await admin
        .from('shared_plans')
        .update({ expires_at: expiresAt })
        .eq('id', id)
        .eq('owner_email', authed.email)
        .eq('revoked', false)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!data) return res.status(404).json({ error: 'Plan not found.' });
      return res.json({ ok: true, expiresAt });
    }

    // ---- Publish a plan ----
    const plan = cleanPlan(req.body?.plan);
    if (!plan) return res.status(400).json({ error: 'There is no plan to share.' });

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count: recent, error: recentErr } = await admin
      .from('shared_plans')
      .select('id', { count: 'exact', head: true })
      .eq('owner_email', authed.email)
      .gte('created_at', since);
    if (recentErr) throw recentErr;
    if ((recent ?? 0) >= MAX_NEW_PER_DAY) {
      return res.status(429).json({ error: 'You have created a lot of share links today. Please try again tomorrow.' });
    }

    const { count: active, error: activeErr } = await admin
      .from('shared_plans')
      .select('id', { count: 'exact', head: true })
      .eq('owner_email', authed.email)
      .eq('revoked', false)
      .gt('expires_at', new Date().toISOString());
    if (activeErr) throw activeErr;
    if ((active ?? 0) >= MAX_ACTIVE) {
      return res.status(429).json({ error: 'You have too many active share links. Switch some off first.' });
    }

    // A 10-character random id collides almost never; retry a few times if it does.
    const expiresAt = expiryFromNow();
    for (let attempt = 0; attempt < 3; attempt++) {
      const id = newId();
      const { error } = await admin.from('shared_plans').insert({
        id,
        owner_email: authed.email,
        mode: 'date_night',
        title: str(plan.title, 160),
        plan,
        city: str(req.body?.city, 80),
        occasion: str(req.body?.occasion, 80),
        expires_at: expiresAt,
      });
      if (!error) return res.json({ id, expiresAt });
      if (error.code !== '23505') throw error;
    }
    throw new Error('Could not allocate a share id');
  } catch (err) {
    console.error('Share error:', err);
    return res.status(500).json({ error: 'Could not create a share link. Please try again.' });
  }
}
