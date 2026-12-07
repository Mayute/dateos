import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Heart, MapPin, Clock, ChevronDown, ChevronUp,
  Share2, BookmarkPlus, Check, Star, Shirt, Lock, Undo2
} from 'lucide-react';
import { DatePlan, PlanFormData } from '../types';
import { authedFetch, getSessionEmail, saveDatePlan, SaveLimitError, TRIAL_PLANS } from '../lib/userStore';
import { totalLabel, forTwoLabel } from '../lib/costs';
import PaywallModal from '../components/PaywallModal';
import ShareDialog from '../components/ShareDialog';
import StopControls from '../components/StopControls';
import { isExperience, removeStop, moveStop, applyReplacement, endMinutes, type Replacement } from '../lib/experience';
import Footer from '../components/Footer';
import { resolveWhen } from '../lib/when';

interface ResultData {
  plan: DatePlan;
  formData: PlanFormData;
  /** 'limited' = itinerary-only plan (no What to Wear / Date Tips / saving). Missing = full. */
  access?: 'full' | 'limited';
  quota?: { isPremium: boolean; trialUsed: number; trialLeft: number } | null;
}

function LockedCard({ title, blurb, onUnlock }: { title: string; blurb: string; onUnlock: () => void }) {
  return (
    <div className="rounded-2xl p-6 relative overflow-hidden"
      style={{ background: 'rgba(240,237,232,0.03)', border: '1px solid rgba(240,237,232,0.08)' }}>
      <div className="flex items-center gap-2 mb-4">
        <Lock size={13} style={{ color: '#c9a84c' }} />
        <span className="text-xs font-medium tracking-widest uppercase" style={{ color: 'rgba(240,237,232,0.4)' }}>{title}</span>
        <span className="ml-auto text-xs font-semibold px-2 py-0.5 rounded-full"
          style={{ background: 'rgba(201,168,76,0.15)', color: '#c9a84c', fontFamily: 'Outfit, sans-serif' }}>Premium</span>
      </div>
      <div className="space-y-2 mb-5 select-none" aria-hidden="true" style={{ filter: 'blur(5px)', opacity: 0.45 }}>
        <div className="h-3 rounded" style={{ background: 'rgba(240,237,232,0.5)', width: '95%' }} />
        <div className="h-3 rounded" style={{ background: 'rgba(240,237,232,0.5)', width: '88%' }} />
        <div className="h-3 rounded" style={{ background: 'rgba(240,237,232,0.5)', width: '62%' }} />
      </div>
      <p className="text-sm mb-4" style={{ color: 'rgba(240,237,232,0.55)', fontFamily: 'Outfit, sans-serif' }}>{blurb}</p>
      <button onClick={onUnlock} className="btn-rose text-sm px-5 py-2.5" style={{ fontFamily: 'Outfit, sans-serif' }}>
        Unlock with Premium
      </button>
    </div>
  );
}

function UsageBanner({ quota, access }: { quota?: ResultData['quota']; access?: 'full' | 'limited' }) {
  if (!quota || quota.isPremium) return null;
  let text: string;
  if (access === 'limited') {
    text = "This is your free itinerary-only plan for the month. Go Premium for What to Wear, Date Tips and unlimited plans.";
  } else if (quota.trialLeft > 0) {
    text = `Free plan ${quota.trialUsed} of ${TRIAL_PLANS} used · ${quota.trialLeft} left`;
  } else {
    text = "That was your last full plan. After this you get 1 itinerary-only plan a month, or go Premium for unlimited.";
  }
  return (
    <div className="mb-6 px-4 py-3 rounded-xl text-center text-xs"
      style={{ background: 'rgba(232,85,106,0.08)', border: '1px solid rgba(232,85,106,0.2)', color: 'rgba(240,237,232,0.7)', fontFamily: 'Outfit, sans-serif' }}>
      {text}
    </div>
  );
}

function MapsLink({ address }: { address: string }) {
  if (!address) return null;
  const href = `https://maps.google.com/?q=${encodeURIComponent(address)}`;
  return (
    
      <a href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center gap-1.5 transition-colors duration-150"
      style={{ color: 'rgba(240,237,232,0.85)', textDecoration: 'underline', textDecorationColor: 'rgba(240,237,232,0.3)', textUnderlineOffset: '2px' }}
    >
      <MapPin size={11} style={{ flexShrink: 0 }} />
      {address}
    </a>
  );
}

function DressCodeText({ text, fallbackVenueName }: { text: string; fallbackVenueName?: string }) {
  const MARKER = 'sets the dress standard';
  const markerIndex = text.indexOf(MARKER);
  if (markerIndex !== -1) {
    const venueName = text.slice(0, markerIndex).trim();
    const rest = text.slice(markerIndex);
    return (
      <>
        <span style={{ color: '#fb7185', fontWeight: 700 }}>{venueName}</span>
        {' '}
        {rest}
      </>
    );
  }
  if (fallbackVenueName) {
    const idx = text.indexOf(fallbackVenueName);
    if (idx !== -1) {
      return (
        <>
          {text.slice(0, idx)}
          <span style={{ color: '#fb7185', fontWeight: 700 }}>{fallbackVenueName}</span>
          {text.slice(idx + fallbackVenueName.length)}
        </>
      );
    }
  }
  return <>{text}</>;
}

export default function ResultPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<ResultData | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [backupOpen, setBackupOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveLimitHit, setSaveLimitHit] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showPaywall, setShowPaywall] = useState(false);
  // Full Experience editing
  const [history, setHistory] = useState<DatePlan[]>([]);
  const [swapsLeft, setSwapsLeft] = useState<number | null>(null);
  const [swapBusyIndex, setSwapBusyIndex] = useState<number | null>(null);
  const [swapError, setSwapError] = useState<{ index: number; message: string } | null>(null);
  const [pending, setPending] = useState<{ index: number; options: Replacement['stop'][] } | null>(null);
  const [rejected, setRejected] = useState<string[]>([]);
  const [editNote, setEditNote] = useState('');

  useEffect(() => {
    const raw = sessionStorage.getItem('dateos_result');
    if (!raw) {
      navigate('/plan');
      return;
    }
    try {
      const parsed = JSON.parse(raw);
      if (!parsed.plan) {
        setParseError(`Stored data is missing 'plan' field. Raw: ${raw}`);
        return;
      }
      setData(parsed);
    } catch (e) {
      setParseError(`Failed to parse stored plan: ${e}. Raw: ${raw}`);
    }

  }, [navigate]);

  if (parseError) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-6" style={{ background: '#0c0c10' }}>
        <div className="max-w-2xl w-full p-6 rounded-2xl" style={{ background: '#13131a', border: '1px solid rgba(232,85,106,0.3)' }}>
          <h2 className="font-serif text-xl font-medium mb-3" style={{ color: '#e8556a' }}>Something went wrong rendering your plan</h2>
          <pre className="text-xs overflow-auto p-4 rounded-xl mb-4 whitespace-pre-wrap" style={{ background: 'rgba(0,0,0,0.4)', color: 'rgba(240,237,232,0.6)', maxHeight: '300px' }}>
            {parseError}
          </pre>
          <button onClick={() => navigate('/plan')} className="btn-rose flex items-center gap-2 text-sm" style={{ fontFamily: 'Outfit, sans-serif' }}>
            Try Again
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { plan, formData } = data;
  const isLimited = data.access === 'limited';
  const canSave = !isLimited;
  const exp = isExperience(plan);
  const editingLocked = swapBusyIndex !== null || pending !== null;

  // Every edit goes through here: keep the last 3 versions for Undo, keep the page's copy in sync,
  // and un-mark "Saved" because the saved copy no longer matches what is on screen.
  const commitPlan = (next: DatePlan, note: string, pushHistory = true) => {
    if (pushHistory) setHistory(h => [...h, plan].slice(-3));
    const updated = { ...data, plan: next };
    setData(updated);
    try { sessionStorage.setItem('dateos_result', JSON.stringify(updated)); } catch { /* storage full or blocked */ }
    setSaved(false);
    setSaveError('');
    setSaveLimitHit(false);
    setEditNote(note);
  };

  const ROUGH_TRAVEL = 'Travel times next to a stop you moved or removed are rough estimates (15 min) until maps arrive.';
  const handleMove = (i: number, dir: -1 | 1) => commitPlan(moveStop(plan, i, dir), ROUGH_TRAVEL);
  const handleRemove = (i: number) => commitPlan(removeStop(plan, i), i > 0 && i < plan.timeline.length - 1 ? ROUGH_TRAVEL : 'Stop removed.');
  const handleUndo = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory(h => h.slice(0, -1));
    commitPlan(prev, 'Last change undone.', false);
  };

  const handleFind = async (i: number, reason: string) => {
    const stop = plan.timeline[i];
    if (!plan.planId || !stop?.id) return;
    setSwapBusyIndex(i);
    setSwapError(null);
    setPending(null);
    try {
      const res = await authedFetch('/api/swap-stop', {
        method: 'POST',
        body: JSON.stringify({
          planId: plan.planId,
          stopId: stop.id,
          reason,
          context: {
            city: formData.city,
            occasion: formData.occasion,
            vibe: formData.vibes.join(', '),
            budget: formData.budget,
            when: formData.whenResolved ?? resolveWhen(formData.dayTime),
            rejected,
            stops: plan.timeline.map(t => ({
              id: t.id, category: t.category, venueName: t.venueName, venueType: t.venueType,
              address: t.address, time: t.time, durationMin: t.durationMin, priceLow: t.priceLow, priceHigh: t.priceHigh,
            })),
          },
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (body.code === 'SWAP_LIMIT') setSwapsLeft(0);
        setSwapError({ index: i, message: body.error || 'Could not find an alternative. Please try again.' });
        return;
      }
      if (typeof body.swapsLeft === 'number') setSwapsLeft(body.swapsLeft);
      const options: Replacement['stop'][] = Array.isArray(body.options) && body.options.length
        ? body.options
        : body.stop ? [body.stop] : [];
      if (options.length === 0) {
        setSwapError({ index: i, message: 'Could not find a good alternative. Please try again.' });
        return;
      }
      setPending({ index: i, options });
    } catch {
      setSwapError({ index: i, message: 'Could not reach the server. Please try again.' });
    } finally {
      setSwapBusyIndex(null);
    }
  };

  const handleAccept = (optionIndex: number = 0) => {
    if (!pending) return;
    const chosen = pending.options[optionIndex];
    if (!chosen) return;
    const original = plan.timeline[pending.index]?.venueName;
    const next = applyReplacement(plan, pending.index, chosen);
    const shift = endMinutes(next.timeline) - endMinutes(plan.timeline);
    // The original and the options not chosen are not offered again for this plan.
    const unused = [original, ...pending.options.filter((_, i) => i !== optionIndex).map(o => o.venue_name)].filter((n): n is string => !!n);
    setRejected(r => [...r, ...unused].slice(-18));
    commitPlan(next, shift === 0
      ? 'Stop replaced.'
      : `Stop replaced. Later stops moved ${shift > 0 ? 'later' : 'earlier'} by ${Math.abs(shift)} min.`);
    setPending(null);
  };

  const handleDismiss = () => {
    if (pending) setRejected(r => [...r, ...pending.options.map(o => o.venue_name)].slice(-18));
    setPending(null);
  };

  const handleSave = async () => {
    const email = await getSessionEmail();
    if (!email) {
      setSaveError('Sign in to save this plan.');
      return;
    }
    setSaving(true);
    setSaveError('');
    setSaveLimitHit(false);
    try {
      await saveDatePlan(email, plan, formData);
      setSaved(true);
    } catch (e: any) {
      if (e instanceof SaveLimitError) setSaveLimitHit(true);
      setSaveError(e?.message || 'Could not save this plan. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col" style={{ background: '#0c0c10' }}>
      {showShare && (
        <ShareDialog plan={plan} city={formData.city} occasion={formData.occasion} onClose={() => setShowShare(false)} />
      )}
      {showPaywall && (
        <PaywallModal
          onClose={() => setShowPaywall(false)}
          title="Unlock the full DateOS"
          subtitle="What to Wear, Date Tips, saved plans and unlimited plans."
        />
      )}
      {/* Top bar */}
      <div className="sticky top-0 z-40" style={{ background: 'rgba(12,12,16,0.9)', backdropFilter: 'blur(12px)', borderBottom: '1px solid rgba(240,237,232,0.06)' }}>
        <div className="max-w-3xl mx-auto px-6 h-16 flex items-center justify-between">
          <button
            onClick={() => navigate('/plan')}
            className="flex items-center gap-2 text-sm transition-colors duration-200"
            style={{ color: 'rgba(240,237,232,0.5)' }}
            onMouseEnter={e => (e.currentTarget.style.color = '#f0ede8')}
            onMouseLeave={e => (e.currentTarget.style.color = 'rgba(240,237,232,0.5)')}
          >
            <ArrowLeft size={16} />
            Back
          </button>
          <span className="font-serif text-xl font-medium"><span style={{ color: '#f0ede8' }}>Date</span><span style={{ color: '#e8556a' }}>OS</span></span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowShare(true)}
              className="flex items-center gap-1.5 text-sm px-4 py-2 rounded-full transition-all duration-200"
              style={{ color: 'rgba(240,237,232,0.5)', border: '1px solid rgba(240,237,232,0.1)' }}
              onMouseEnter={e => (e.currentTarget.style.color = '#f0ede8')}
              onMouseLeave={e => (e.currentTarget.style.color = 'rgba(240,237,232,0.5)')}
            >
              <Share2 size={14} />
              Share
            </button>
          </div>
        </div>
      </div>

      <div className="flex-1 max-w-3xl mx-auto px-6 py-12 space-y-6 animate-fade-in w-full">

        <UsageBanner quota={data.quota} access={data.access} />

        {/* Hero header */}
        <div className="text-center mb-10">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full mb-5 text-xs font-medium"
            style={{ background: 'rgba(232,85,106,0.1)', border: '1px solid rgba(232,85,106,0.2)', color: '#e8556a' }}>
            <Heart size={11} fill="#e8556a" />
            {formData.occasion} · {formData.city}
          </div>
          <h1 className="font-serif font-medium leading-tight mb-4"
            style={{ fontSize: 'clamp(2rem, 5vw, 3.5rem)', color: '#f0ede8' }}>
            {plan.title}
          </h1>
          <p className="font-serif text-lg italic max-w-xl mx-auto"
            style={{ color: 'rgba(240,237,232,0.55)', lineHeight: '1.6' }}>
            {plan.vibeSummary}
          </p>
        </div>

        {/* Neighborhood */}
        <SectionCard>
          <div className="flex items-start gap-3 mb-3">
            <div className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5"
              style={{ background: 'rgba(232,85,106,0.15)', border: '1px solid rgba(232,85,106,0.25)' }}>
              <MapPin size={14} style={{ color: '#e8556a' }} />
            </div>
            <div>
              <p className="text-xs font-medium tracking-widest uppercase mb-1" style={{ color: 'rgba(240,237,232,0.35)' }}>The Neighborhood</p>
              <h2 className="font-serif text-2xl font-medium" style={{ color: '#f0ede8' }}>{plan.neighborhood.name}</h2>
            </div>
          </div>
          <p className="text-sm leading-relaxed pl-11" style={{ color: 'rgba(240,237,232,0.6)' }}>
            {plan.neighborhood.whyThisNeighborhood}
          </p>
        </SectionCard>

        {/* Timeline */}
        <div>
          <div className="flex items-center gap-3 mb-4 px-1">
            <Clock size={14} style={{ color: '#e8556a' }} />
            <span className="text-xs font-medium tracking-widest uppercase" style={{ color: 'rgba(240,237,232,0.4)' }}>{exp ? 'Your Experience' : 'Your Evening'}</span>
          </div>
          {exp && (editNote || history.length > 0) && (
            <div className="mb-3 px-4 py-3 rounded-xl flex items-center gap-3 text-xs"
              style={{ background: 'rgba(240,237,232,0.04)', border: '1px solid rgba(240,237,232,0.08)', color: 'rgba(240,237,232,0.6)', fontFamily: 'Outfit, sans-serif' }}>
              <span className="flex-1">{editNote || 'You have edited this plan.'}</span>
              {history.length > 0 && (
                <button type="button" onClick={handleUndo} disabled={editingLocked}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-full"
                  style={{ color: '#f0ede8', border: '1px solid rgba(240,237,232,0.2)', opacity: editingLocked ? 0.5 : 1 }}>
                  <Undo2 size={12} /> Undo
                </button>
              )}
            </div>
          )}
          <div className="space-y-3">
            {plan.timeline.map((stop, i) => (
              <TimelineCard
                key={stop.id ?? i}
                stop={stop}
                index={i}
                experience={exp}
                controls={exp ? (
                  <StopControls
                    stop={stop}
                    index={i}
                    count={plan.timeline.length}
                    canReplace={!!plan.planId && !!stop.id}
                    canRemove={plan.timeline.length > 2}
                    locked={editingLocked && !(pending && pending.index === i)}
                    searching={swapBusyIndex === i}
                    swapsLeft={swapsLeft}
                    error={swapError && swapError.index === i ? swapError.message : ''}
                    alternatives={pending && pending.index === i ? pending.options : []}
                    onMove={dir => handleMove(i, dir)}
                    onRemove={() => handleRemove(i)}
                    onFind={reason => handleFind(i, reason)}
                    onAccept={handleAccept}
                    onDismiss={handleDismiss}
                  />
                ) : undefined}
              />
            ))}
          </div>
        </div>

        {/* Backup option (Full Experience plans have none) */}
        {plan.backupOption.venueName && (
        <SectionCard>
          <button
            className="w-full flex items-center justify-between"
            onClick={() => setBackupOpen(p => !p)}
          >
            <div className="flex items-center gap-2">
              <Star size={14} style={{ color: '#c9a84c' }} />
              <span className="font-medium text-sm" style={{ color: '#f0ede8' }}>Backup Option</span>
            </div>
            {backupOpen ? <ChevronUp size={16} style={{ color: 'rgba(240,237,232,0.4)' }} /> : <ChevronDown size={16} style={{ color: 'rgba(240,237,232,0.4)' }} />}
          </button>
          {backupOpen && (
            <div className="mt-4 pt-4 animate-fade-in" style={{ borderTop: '1px solid rgba(240,237,232,0.08)' }}>
              <div className="flex items-start justify-between gap-4 mb-2">
                <div>
                  <h3 className="font-serif text-xl font-medium" style={{ color: '#f0ede8' }}>{plan.backupOption.venueName}</h3>
                  <p className="text-xs mt-0.5" style={{ color: 'rgba(240,237,232,0.4)' }}>{plan.backupOption.venueType}</p>
                </div>
              </div>
              <div className="text-xs mb-2">
                <MapsLink address={plan.backupOption.address} />
              </div>
              <p className="text-sm leading-relaxed" style={{ color: 'rgba(240,237,232,0.6)' }}>{plan.backupOption.whyItWorks}</p>
            </div>
          )}
        </SectionCard>
        )}

        {/* Date tips */}
        {isLimited ? (
          <LockedCard
            title="Date Tips"
            blurb="Insider tips to make this date go smoothly."
            onUnlock={() => setShowPaywall(true)}
          />
        ) : (
        <SectionCard>
          <div className="flex items-center gap-2 mb-4">
            <Heart size={13} fill="#e8556a" style={{ color: '#e8556a' }} />
            <span className="text-xs font-medium tracking-widest uppercase" style={{ color: 'rgba(240,237,232,0.4)' }}>Date Tips</span>
          </div>
          <div className="space-y-3">
            {plan.dateTips.map((tip, i) => (
              <div key={i} className="flex items-start gap-3">
                <div className="w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5"
                  style={{ background: 'rgba(232,85,106,0.12)', border: '1px solid rgba(232,85,106,0.2)' }}>
                  <Heart size={9} fill="#e8556a" style={{ color: '#e8556a' }} />
                </div>
                <p className="text-sm leading-relaxed" style={{ color: 'rgba(240,237,232,0.65)' }}>{tip}</p>
              </div>
            ))}
          </div>
        </SectionCard>
        )}

        {/* What to Wear */}
        {isLimited && (
          <LockedCard
            title="What to Wear"
            blurb="Outfit guidance matched to your venues and the vibe of the night."
            onUnlock={() => setShowPaywall(true)}
          />
        )}
        {!isLimited && plan.dressCode && (
          <SectionCard>
            <div className="flex items-center gap-2 mb-4">
              <Shirt size={13} style={{ color: '#e8556a' }} />
              <span className="text-xs font-medium tracking-widest uppercase" style={{ color: 'rgba(240,237,232,0.4)' }}>What to Wear</span>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5"
                style={{ background: 'rgba(232,85,106,0.12)', border: '1px solid rgba(232,85,106,0.2)' }}>
                <Shirt size={9} style={{ color: '#e8556a' }} />
              </div>
              <p className="text-sm leading-relaxed" style={{ color: 'rgba(240,237,232,0.65)' }}>
                <DressCodeText text={plan.dressCode} fallbackVenueName={plan.timeline[0]?.venueName} />
              </p>
            </div>
          </SectionCard>
        )}

        {/* Total cost */}
        <div className="px-6 py-5 rounded-2xl text-center"
          style={{ background: 'rgba(201,168,76,0.08)', border: '1px solid rgba(201,168,76,0.2)' }}>
          <p className="text-xs font-medium tracking-widest uppercase mb-1" style={{ color: 'rgba(201,168,76,0.6)' }}>Estimated Total</p>
          <p className="font-serif text-3xl font-medium" style={{ color: '#c9a84c' }}>{totalLabel(plan)}</p>
          <p className="text-xs mt-1" style={{ color: 'rgba(240,237,232,0.3)' }}>
            {exp ? 'per person, estimated — confirm prices and hours with each venue' : 'per person, including drinks & tip'}{forTwoLabel(plan) ? ` · ${forTwoLabel(plan)}` : ''}
          </p>
        </div>

        {/* Action buttons */}
        <div className="flex flex-col sm:flex-row gap-3 pt-2">
        {canSave && (
            <div className="flex-1 flex flex-col gap-2">
              <button
                onClick={handleSave}
                disabled={saved || saving}
                className="btn-rose flex-1 flex items-center justify-center gap-2 py-4 w-full"
                style={{
                  fontFamily: 'Outfit, sans-serif',
                  opacity: saved || saving ? 0.7 : 1,
                }}
              >
                {saved ? <Check size={16} /> : <BookmarkPlus size={16} />}
                {saved ? 'Saved!' : saving ? 'Saving...' : 'Save This Plan'}
              </button>
              {saveError && (
                <p className="text-xs" style={{ color: '#e8556a', fontFamily: 'Outfit, sans-serif' }}>
                  {saveError}
                </p>
              )}
              {saveLimitHit && (
                <button
                  onClick={() => setShowPaywall(true)}
                  className="btn-rose flex items-center justify-center gap-2 py-3 w-full text-sm"
                  style={{ fontFamily: 'Outfit, sans-serif' }}
                >
                  Upgrade to Premium
                </button>
              )}
            </div>
          )}
          <button
            onClick={() => navigate('/plan')}
            className="btn-rose flex-1 flex items-center justify-center gap-2 py-4"
            style={{ fontFamily: 'Outfit, sans-serif' }}
          >
            Plan Another Date
            <ArrowRight size={16} />
          </button>
        </div>
{/* Feedback */}
<FeedbackWidget planTitle={plan.title} />
        {/* Disclaimer */}
        <p className="text-xs leading-relaxed text-center pb-6"
          style={{ color: 'rgba(240,237,232,0.25)', fontFamily: 'Outfit, sans-serif', maxWidth: '520px', margin: '0 auto' }}>
          DateOS recommendations are AI-generated suggestions for inspiration purposes only. Please confirm venue availability, hours, and reservations directly before your date. DateOS is not responsible for changes in restaurant operations, closures, or event availability.
        </p>
      </div>

      <Footer />
    </div>
  );
}

function SectionCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="p-6 rounded-2xl" style={{ background: '#13131a', border: '1px solid rgba(240,237,232,0.07)' }}>
      {children}
    </div>
  );
}

function TimelineCard({ stop, index, experience, controls }: { stop: import('../types').TimelineStop; index: number; experience?: boolean; controls?: React.ReactNode }) {
  const [open, setOpen] = useState(true);

  return (
    <div className="rounded-2xl overflow-hidden transition-all duration-300"
      style={{ background: '#13131a', border: '1px solid rgba(240,237,232,0.07)' }}>
      <button
        className="w-full px-6 py-5 flex items-center gap-4 text-left"
        onClick={() => setOpen(p => !p)}
      >
        <div className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 text-xs font-bold"
          style={{ background: 'rgba(232,85,106,0.12)', border: '1px solid rgba(232,85,106,0.2)', color: '#e8556a' }}>
          {index + 1}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="time-badge">{stop.time}</span>
            <h3 className="font-serif text-lg font-medium" style={{ color: '#f0ede8' }}>{stop.venueName}</h3>
          </div>
          <p className="text-xs mt-0.5 truncate" style={{ color: 'rgba(240,237,232,0.4)' }}>{stop.venueType}</p>
          {experience && typeof stop.durationMin === 'number' && (
            <p className="text-xs mt-1" style={{ color: 'rgba(240,237,232,0.45)', fontFamily: 'Outfit, sans-serif' }}>
              About {stop.durationMin} min here
              {index > 0 && typeof stop.travelMin === 'number' ? ` · ${stop.travelMin} min from the previous stop (estimate)` : ''}
            </p>
          )}
        </div>
        {open ? <ChevronUp size={16} style={{ color: 'rgba(240,237,232,0.3)', flexShrink: 0 }} /> : <ChevronDown size={16} style={{ color: 'rgba(240,237,232,0.3)', flexShrink: 0 }} />}
      </button>

      {open && (
        <div className="px-6 pb-6 animate-fade-in" style={{ borderTop: '1px solid rgba(240,237,232,0.05)' }}>
          <div className="text-xs pt-4 mb-3">
            <MapsLink address={stop.address} />
          </div>

          <p className="text-sm leading-relaxed mb-4" style={{ color: 'rgba(240,237,232,0.6)' }}>
            <span className="font-medium" style={{ color: 'rgba(240,237,232,0.8)' }}>Why here: </span>
            {stop.whyHere}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-1 px-4 py-3 rounded-xl"
              style={{ background: 'rgba(201,168,76,0.08)', border: '1px solid rgba(201,168,76,0.15)' }}>
              <p className="text-xs mb-1" style={{ color: 'rgba(201,168,76,0.6)', fontWeight: 500 }}>Must order</p>
              <p className="text-sm gold-highlight">{stop.mustOrder}</p>
            </div>
            <div className="px-4 py-3 rounded-xl" style={{ background: 'rgba(240,237,232,0.04)', border: '1px solid rgba(240,237,232,0.07)' }}>
              <p className="text-xs mb-1" style={{ color: 'rgba(240,237,232,0.35)', fontWeight: 500 }}>Per person</p>
              <p className="text-sm" style={{ color: '#f0ede8' }}>{stop.pricePerPerson}</p>
            </div>
            <div className="px-4 py-3 rounded-xl" style={{ background: 'rgba(240,237,232,0.04)', border: '1px solid rgba(240,237,232,0.07)' }}>
              <p className="text-xs mb-1" style={{ color: 'rgba(240,237,232,0.35)', fontWeight: 500 }}>Booking tip</p>
              <p className="text-sm" style={{ color: '#f0ede8' }}>{stop.bookingTip}</p>
            </div>
          </div>
        </div>
      )}
      {controls}
    </div>
  );
}
function FeedbackWidget({ planTitle }: { planTitle: string }) {
  const [rating, setRating] = useState<'up' | 'down' | null>(null);
  const [comment, setComment] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit() {
    if (!rating) return;
    setLoading(true);
    try {
      await authedFetch('/api/feedback', {
        method: 'POST',
        body: JSON.stringify({ rating, comment, plan_title: planTitle }),
      });
      setSubmitted(true);
    } catch {
      // fail silently
    } finally {
      setLoading(false);
    }
  }

  if (submitted) {
    return (
      <div className="text-center py-4">
        <p className="text-sm" style={{ color: 'rgba(240,237,232,0.4)', fontFamily: 'Outfit, sans-serif' }}>
          Thanks for the feedback 🙏
        </p>
      </div>
    );
  }

  return (
    <div className="py-4 text-center">
      <p className="text-xs mb-3" style={{ color: 'rgba(240,237,232,0.35)', fontFamily: 'Outfit, sans-serif' }}>
        How was this plan?
      </p>
      <div className="flex items-center justify-center gap-3 mb-3">
        <button
          onClick={() => setRating('up')}
          className="w-10 h-10 rounded-full flex items-center justify-center text-lg transition-all duration-200"
          style={{
            background: rating === 'up' ? 'rgba(232,85,106,0.2)' : 'rgba(240,237,232,0.05)',
            border: rating === 'up' ? '1px solid rgba(232,85,106,0.4)' : '1px solid rgba(240,237,232,0.1)',
          }}
        >
          👍
        </button>
        <button
          onClick={() => setRating('down')}
          className="w-10 h-10 rounded-full flex items-center justify-center text-lg transition-all duration-200"
          style={{
            background: rating === 'down' ? 'rgba(232,85,106,0.2)' : 'rgba(240,237,232,0.05)',
            border: rating === 'down' ? '1px solid rgba(232,85,106,0.4)' : '1px solid rgba(240,237,232,0.1)',
          }}
        >
          👎
        </button>
      </div>
      {rating && (
        <div className="max-w-sm mx-auto">
          <input
            type="text"
            placeholder={rating === 'up' ? 'What did you love?' : 'What could be better?'}
            value={comment}
            onChange={e => setComment(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSubmit()}
            className="w-full px-4 py-2 rounded-xl text-sm mb-3"
            style={{
              background: 'rgba(240,237,232,0.06)',
              border: '1px solid rgba(240,237,232,0.1)',
              color: '#f0ede8',
              outline: 'none',
              fontFamily: 'Outfit, sans-serif',
            }}
          />
          <button
            onClick={handleSubmit}
            disabled={loading}
            className="btn-rose text-sm px-6 py-2"
            style={{ fontFamily: 'Outfit, sans-serif', opacity: loading ? 0.6 : 1 }}
          >
            {loading ? 'Sending...' : 'Send'}
          </button>
        </div>
      )}
    </div>
  );
}