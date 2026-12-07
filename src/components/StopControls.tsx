import { useState } from 'react';
import { ArrowUp, ArrowDown, Trash2, RefreshCw, Check, X } from 'lucide-react';
import type { TimelineStop } from '../types';
import { formatRange } from '../lib/costs';

const REASONS = ['Cheaper', 'Different vibe', 'Quieter', 'More active'];

export type Alternative = {
  venue_name: string;
  venue_type: string;
  address: string;
  why_here: string;
  vs_original?: string;
  price_per_person: string;
  price_low?: number;
  price_high?: number;
  duration_min: number;
};

type Props = {
  stop: TimelineStop;
  index: number;
  count: number;
  /** Replace needs a plan the server issued an id for. Moving and removing do not. */
  canReplace: boolean;
  canRemove: boolean;
  /** Buttons are disabled (another stop is being searched, or an alternative is waiting for a decision). */
  locked: boolean;
  /** This stop's alternative is being fetched right now. */
  searching: boolean;
  swapsLeft: number | null;
  error: string;
  /** Up to three server-approved options; empty when nothing is waiting for a decision. */
  alternatives: Alternative[];
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
  onFind: (reason: string) => void;
  onAccept: (optionIndex: number) => void;
  onDismiss: () => void;
};

export default function StopControls(p: Props) {
  const [picking, setPicking] = useState(false);
  const [reason, setReason] = useState('');
  const [custom, setCustom] = useState('');

  const btn = 'flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full transition-colors duration-150';
  const btnStyle = { color: 'rgba(240,237,232,0.6)', border: '1px solid rgba(240,237,232,0.12)', fontFamily: 'Outfit, sans-serif' } as const;
  const out = p.swapsLeft === 0;

  if (p.alternatives.length > 0) {
    const many = p.alternatives.length > 1;
    return (
      <div className="mx-6 mb-5 mt-1 rounded-xl p-4" style={{ background: 'rgba(201,168,76,0.07)', border: '1px solid rgba(201,168,76,0.25)' }}>
        <p className="text-xs font-medium tracking-widest uppercase mb-3" style={{ color: 'rgba(201,168,76,0.8)' }}>
          {many ? `${p.alternatives.length} ideas instead` : 'Suggested instead'}
        </p>
        <div className="flex flex-col gap-3">
          {p.alternatives.map((a, i) => {
            const price = typeof a.price_low === 'number' && typeof a.price_high === 'number' ? formatRange(a.price_low, a.price_high) + ' per person' : a.price_per_person;
            return (
              <div key={`${a.venue_name}-${i}`} className="rounded-lg p-3" style={many ? { background: 'rgba(240,237,232,0.04)', border: '1px solid rgba(240,237,232,0.08)' } : undefined}>
                <h4 className="font-serif text-lg font-medium" style={{ color: '#f0ede8' }}>{a.venue_name}</h4>
                <p className="text-xs mb-2" style={{ color: 'rgba(240,237,232,0.45)' }}>{[a.venue_type, a.address].filter(Boolean).join(' · ')}</p>
                <p className="text-sm mb-2" style={{ color: 'rgba(240,237,232,0.65)' }}>{a.why_here}</p>
                {a.vs_original && (
                  <p className="text-xs mb-2" style={{ color: 'rgba(201,168,76,0.85)', fontFamily: 'Outfit, sans-serif' }}>Instead of the original: {a.vs_original}</p>
                )}
                <p className="text-xs mb-3" style={{ color: 'rgba(240,237,232,0.5)', fontFamily: 'Outfit, sans-serif' }}>
                  {price}{price ? ' · ' : ''}about {a.duration_min} min · estimated, confirm with the venue
                </p>
                <button type="button" onClick={() => p.onAccept(i)} className="btn-rose flex items-center gap-1.5 text-sm px-4 py-2" style={{ fontFamily: 'Outfit, sans-serif' }}>
                  <Check size={14} /> Use this
                </button>
              </div>
            );
          })}
        </div>
        <button type="button" onClick={p.onDismiss} className={`${btn} mt-3`} style={btnStyle}>
          <X size={12} /> Keep the original
        </button>
      </div>
    );
  }

  return (
    <div className="px-6 pb-5">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-label="Move this stop earlier" disabled={p.index === 0 || p.locked || p.searching} onClick={() => p.onMove(-1)} className={btn} style={{ ...btnStyle, opacity: p.index === 0 ? 0.35 : 1 }}>
          <ArrowUp size={12} /> Earlier
        </button>
        <button type="button" aria-label="Move this stop later" disabled={p.index === p.count - 1 || p.locked || p.searching} onClick={() => p.onMove(1)} className={btn} style={{ ...btnStyle, opacity: p.index === p.count - 1 ? 0.35 : 1 }}>
          <ArrowDown size={12} /> Later
        </button>
        {p.canRemove && (
          <button type="button" aria-label="Remove this stop" disabled={p.locked || p.searching} onClick={p.onRemove} className={btn} style={btnStyle}>
            <Trash2 size={12} /> Remove
          </button>
        )}
        {p.canReplace && (
          <button type="button" disabled={p.locked || p.searching || out} onClick={() => setPicking(v => !v)} className={btn}
            style={{ ...btnStyle, color: out ? 'rgba(240,237,232,0.3)' : '#e8556a', border: '1px solid rgba(232,85,106,0.3)', opacity: out ? 0.6 : 1 }}>
            <RefreshCw size={12} /> Replace{p.swapsLeft !== null ? ` · ${p.swapsLeft} left` : ''}
          </button>
        )}
      </div>

      {p.canReplace && out && (
        <p className="text-xs mt-2" style={{ color: 'rgba(240,237,232,0.45)', fontFamily: 'Outfit, sans-serif' }}>
          You've used all 3 replacements for this plan.
        </p>
      )}

      {picking && !out && (
        <div className="mt-3 rounded-xl p-3" style={{ background: 'rgba(240,237,232,0.04)', border: '1px solid rgba(240,237,232,0.08)' }}>
          <p className="text-xs mb-2" style={{ color: 'rgba(240,237,232,0.5)', fontFamily: 'Outfit, sans-serif' }}>What should change? (optional)</p>
          <div className="flex flex-wrap gap-2 mb-2">
            {REASONS.map(r => (
              <button key={r} type="button" onClick={() => { setReason(reason === r ? '' : r); setCustom(''); }} className={`chip-vibe ${reason === r ? 'active' : ''}`}>
                {r}
              </button>
            ))}
          </div>
          <input
            type="text"
            maxLength={120}
            placeholder="Or say it in your own words"
            value={custom}
            onChange={e => { setCustom(e.target.value); setReason(''); }}
            className="w-full px-3 py-2 rounded-lg text-sm mb-3"
            style={{ background: 'rgba(240,237,232,0.06)', border: '1px solid rgba(240,237,232,0.1)', color: '#f0ede8', outline: 'none', fontFamily: 'Outfit, sans-serif' }}
          />
          <button
            type="button"
            disabled={p.locked || p.searching}
            onClick={() => { p.onFind(custom.trim() || reason); setPicking(false); setReason(''); setCustom(''); }}
            className="btn-rose text-sm px-4 py-2"
            style={{ fontFamily: 'Outfit, sans-serif', opacity: p.locked || p.searching ? 0.6 : 1 }}
          >
            Find an alternative
          </button>
          <p className="text-xs mt-2" style={{ color: 'rgba(240,237,232,0.35)', fontFamily: 'Outfit, sans-serif' }}>
            Replacing is free and doesn't use one of your plans. Each plan allows 3.
          </p>
        </div>
      )}

      {p.searching && (
        <p className="text-xs mt-2" style={{ color: 'rgba(240,237,232,0.5)', fontFamily: 'Outfit, sans-serif' }}>Finding an alternative…</p>
      )}
      {p.error && (
        <p className="text-xs mt-2" style={{ color: '#e8556a', fontFamily: 'Outfit, sans-serif' }}>{p.error}</p>
      )}
    </div>
  );
}
