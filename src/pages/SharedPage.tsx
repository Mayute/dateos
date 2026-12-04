import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Heart, MapPin, Clock, ChevronDown, ChevronUp } from 'lucide-react';
import { DatePlan } from '../types';
import Logo from '../components/logo';
import Footer from '../components/Footer';
import { totalLabel, forTwoLabel } from '../lib/costs';

type Shared = { plan: DatePlan; city: string; occasion: string };
type LoadState = 'loading' | 'ready' | 'missing' | 'error';

const card = { background: '#13131a', border: '1px solid rgba(240,237,232,0.07)' };
const label = { color: 'rgba(240,237,232,0.4)' };

// Read-only view of a plan someone shared. No sign-in needed to open it.
export default function SharedPage() {
  const { id } = useParams();
  const [state, setState] = useState<LoadState>('loading');
  const [data, setData] = useState<Shared | null>(null);
  const [backupOpen, setBackupOpen] = useState(false);

  // Shared plans are private links, not search results.
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.appendChild(meta);
    return () => { document.head.removeChild(meta); };
  }, []);

  useEffect(() => {
    let active = true;
    setState('loading');
    fetch(`/api/share?id=${encodeURIComponent(id ?? '')}`)
      .then(async res => {
        if (res.status === 404) {
          if (active) setState('missing');
          return;
        }
        const body = await res.json().catch(() => null);
        if (!res.ok || !body?.plan) throw new Error('Bad response');
        if (active) {
          setData(body as Shared);
          setState('ready');
        }
      })
      .catch(() => { if (active) setState('error'); });
    return () => { active = false; };
  }, [id]);

  if (state === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: '#0c0c10' }}>
        <p className="text-sm" style={{ color: 'rgba(240,237,232,0.4)', fontFamily: 'Outfit, sans-serif' }}>Loading plan…</p>
      </div>
    );
  }

  if (state !== 'ready' || !data) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-6 text-center" style={{ background: '#0c0c10' }}>
        <h1 className="font-serif text-2xl font-medium mb-3" style={{ color: '#f0ede8' }}>
          {state === 'missing' ? 'This plan is no longer available' : 'Could not load this plan'}
        </h1>
        <p className="text-sm mb-6" style={{ color: 'rgba(240,237,232,0.5)', fontFamily: 'Outfit, sans-serif' }}>
          {state === 'missing' ? 'The link may have been switched off or may have expired.' : 'Please check your connection and try again.'}
        </p>
        <Link to="/plan" className="btn-rose text-sm px-6 py-3" style={{ fontFamily: 'Outfit, sans-serif' }}>
          Plan your own date night
        </Link>
      </div>
    );
  }

  const { plan, city, occasion } = data;
  const stops = plan.timeline ?? [];
  const tips = plan.dateTips ?? [];
  const hasBackup = !!plan.backupOption?.venueName;

  return (
    <div className="min-h-screen flex flex-col" style={{ background: '#0c0c10' }}>
      <div className="sticky top-0 z-40" style={{ background: 'rgba(12,12,16,0.9)', backdropFilter: 'blur(12px)', borderBottom: '1px solid rgba(240,237,232,0.06)' }}>
        <div className="max-w-3xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link to="/"><Logo /></Link>
          <Link to="/plan" className="text-sm px-4 py-2 rounded-full" style={{ color: '#f0ede8', border: '1px solid rgba(240,237,232,0.15)', fontFamily: 'Outfit, sans-serif' }}>
            Plan your own
          </Link>
        </div>
      </div>

      <div className="flex-1 max-w-3xl mx-auto px-6 py-12 space-y-6 w-full">
        <div className="text-center mb-8">
          {(occasion || city) && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full mb-5 text-xs font-medium"
              style={{ background: 'rgba(232,85,106,0.1)', border: '1px solid rgba(232,85,106,0.2)', color: '#e8556a' }}>
              <Heart size={11} fill="#e8556a" />
              {[occasion, city].filter(Boolean).join(' · ')}
            </div>
          )}
          <h1 className="font-serif font-medium leading-tight mb-4" style={{ fontSize: 'clamp(2rem, 5vw, 3.25rem)', color: '#f0ede8' }}>
            {plan.title}
          </h1>
          {plan.vibeSummary && (
            <p className="font-serif text-lg italic" style={{ color: 'rgba(240,237,232,0.55)' }}>{plan.vibeSummary}</p>
          )}
        </div>

        {plan.neighborhood?.name && (
          <div className="rounded-2xl p-6" style={card}>
            <div className="flex items-center gap-2 mb-2">
              <MapPin size={13} style={{ color: '#c9a84c' }} />
              <span className="text-xs font-medium tracking-widest uppercase" style={label}>Neighborhood</span>
            </div>
            <p className="font-serif text-xl mb-1" style={{ color: '#f0ede8' }}>{plan.neighborhood.name}</p>
            <p className="text-sm" style={{ color: 'rgba(240,237,232,0.55)', fontFamily: 'Outfit, sans-serif' }}>{plan.neighborhood.whyThisNeighborhood}</p>
          </div>
        )}

        {stops.map((s, i) => (
          <div key={i} className="rounded-2xl p-6" style={card}>
            <div className="flex items-center gap-2 mb-3">
              <Clock size={13} style={{ color: '#c9a84c' }} />
              <span className="text-sm font-medium" style={{ color: '#c9a84c', fontFamily: 'Outfit, sans-serif' }}>{s.time}</span>
              {s.pricePerPerson && (
                <span className="ml-auto text-xs px-2 py-0.5 rounded-full" style={{ background: 'rgba(201,168,76,0.12)', color: '#c9a84c', fontFamily: 'Outfit, sans-serif' }}>
                  {s.pricePerPerson}
                </span>
              )}
            </div>
            <h2 className="font-serif text-2xl font-medium mb-1" style={{ color: '#f0ede8' }}>{s.venueName}</h2>
            <p className="text-xs mb-3" style={{ color: 'rgba(240,237,232,0.4)', fontFamily: 'Outfit, sans-serif' }}>
              {[s.venueType, s.address].filter(Boolean).join(' · ')}
            </p>
            {plan.mode === 'full_experience' && typeof s.durationMin === 'number' && (
              <p className="text-xs mb-3" style={{ color: 'rgba(240,237,232,0.4)', fontFamily: 'Outfit, sans-serif' }}>
                About {s.durationMin} min{i > 0 && typeof s.travelMin === 'number' ? ` · ${s.travelMin} min from the previous stop (estimate)` : ''}
              </p>
            )}
            {s.whyHere && <p className="text-sm mb-3" style={{ color: 'rgba(240,237,232,0.65)', fontFamily: 'Outfit, sans-serif' }}>{s.whyHere}</p>}
            {s.mustOrder && (
              <p className="text-sm mb-2" style={{ color: 'rgba(240,237,232,0.65)', fontFamily: 'Outfit, sans-serif' }}>
                <span style={{ color: '#e8556a' }}>Order: </span>{s.mustOrder}
              </p>
            )}
            {s.bookingTip && (
              <p className="text-sm" style={{ color: 'rgba(240,237,232,0.5)', fontFamily: 'Outfit, sans-serif' }}>
                <span style={{ color: '#e8556a' }}>Booking: </span>{s.bookingTip}
              </p>
            )}
          </div>
        ))}

        {hasBackup && (
          <div className="rounded-2xl overflow-hidden" style={card}>
            <button className="w-full px-6 py-4 flex items-center justify-between text-left" onClick={() => setBackupOpen(o => !o)}>
              <span className="text-xs font-medium tracking-widest uppercase" style={label}>Backup option</span>
              {backupOpen ? <ChevronUp size={16} style={{ color: 'rgba(240,237,232,0.4)' }} /> : <ChevronDown size={16} style={{ color: 'rgba(240,237,232,0.4)' }} />}
            </button>
            {backupOpen && (
              <div className="px-6 pb-6">
                <p className="font-serif text-xl mb-1" style={{ color: '#f0ede8' }}>{plan.backupOption.venueName}</p>
                <p className="text-xs mb-3" style={{ color: 'rgba(240,237,232,0.4)', fontFamily: 'Outfit, sans-serif' }}>
                  {[plan.backupOption.venueType, plan.backupOption.address].filter(Boolean).join(' · ')}
                </p>
                <p className="text-sm" style={{ color: 'rgba(240,237,232,0.6)', fontFamily: 'Outfit, sans-serif' }}>{plan.backupOption.whyItWorks}</p>
              </div>
            )}
          </div>
        )}

        {(plan.totalCostEstimate || forTwoLabel(plan)) && (
          <div className="rounded-2xl p-6 text-center" style={card}>
            <p className="text-xs font-medium tracking-widest uppercase mb-2" style={label}>Estimated total</p>
            <p className="font-serif text-2xl" style={{ color: '#f0ede8' }}>{totalLabel(plan)}</p>
            {forTwoLabel(plan) && (
              <p className="text-xs mt-1" style={{ color: 'rgba(240,237,232,0.4)', fontFamily: 'Outfit, sans-serif' }}>per person · {forTwoLabel(plan)}</p>
            )}
          </div>
        )}

        {plan.dressCode && (
          <div className="rounded-2xl p-6" style={card}>
            <p className="text-xs font-medium tracking-widest uppercase mb-2" style={label}>What to wear</p>
            <p className="text-sm" style={{ color: 'rgba(240,237,232,0.65)', fontFamily: 'Outfit, sans-serif' }}>{plan.dressCode}</p>
          </div>
        )}

        {tips.length > 0 && (
          <div className="rounded-2xl p-6" style={card}>
            <p className="text-xs font-medium tracking-widest uppercase mb-3" style={label}>Date tips</p>
            <ul className="space-y-2">
              {tips.map((t, i) => (
                <li key={i} className="text-sm" style={{ color: 'rgba(240,237,232,0.65)', fontFamily: 'Outfit, sans-serif' }}>{t}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="rounded-2xl p-8 text-center" style={{ background: 'rgba(232,85,106,0.06)', border: '1px solid rgba(232,85,106,0.2)' }}>
          <h2 className="font-serif text-2xl font-medium mb-2" style={{ color: '#f0ede8' }}>Plan your own date night in 60 seconds</h2>
          <p className="text-sm mb-5" style={{ color: 'rgba(240,237,232,0.55)', fontFamily: 'Outfit, sans-serif' }}>
            Tell DateOS your city, vibe and budget and get a complete plan.
          </p>
          <Link to="/plan" className="btn-rose text-sm px-6 py-3 inline-block" style={{ fontFamily: 'Outfit, sans-serif' }}>
            Plan my date night
          </Link>
        </div>

        <p className="text-xs text-center" style={{ color: 'rgba(240,237,232,0.3)', fontFamily: 'Outfit, sans-serif' }}>
          This plan was generated by AI and shared by a DateOS user. Prices, hours and availability are estimates, so confirm with each venue before you go.
        </p>
      </div>

      <Footer />
    </div>
  );
}
