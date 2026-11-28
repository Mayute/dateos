import { useEffect, useState } from 'react';
import { listShareLinks, renewShareLink, revokeShareLink, shareUrl, type ShareLink } from '../lib/userStore';

// Lists the signed-in user's share links so they can copy, renew or switch them off.
export default function ShareLinks({ refreshKey = 0 }: { refreshKey?: number }) {
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function load() {
    try {
      setLinks(await listShareLinks());
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your share links.');
    }
  }

  useEffect(() => { load(); }, [refreshKey]);

  async function act(id: string, fn: (id: string) => Promise<void>) {
    setBusy(id);
    try { await fn(id); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.'); }
    finally { setBusy(null); }
  }

  async function copy(id: string) {
    try { await navigator.clipboard.writeText(shareUrl(id)); setCopiedId(id); setTimeout(() => setCopiedId(null), 2000); } catch { /* ignore */ }
  }

  if (links.length === 0 && !error) return null;

  const font = { fontFamily: 'Outfit, sans-serif' };
  const btn = { color: 'rgba(240,237,232,0.6)', border: '1px solid rgba(240,237,232,0.12)' };

  return (
    <div className="rounded-2xl p-6 mb-8" style={{ background: '#13131a', border: '1px solid rgba(240,237,232,0.07)', ...font }}>
      <h2 className="text-xs font-medium tracking-widest uppercase mb-4" style={{ color: 'rgba(240,237,232,0.4)' }}>Shared links</h2>
      {error && <p className="text-sm mb-3" style={{ color: '#e8556a' }}>{error}</p>}
      <ul className="space-y-3">
        {links.map(l => (
          <li key={l.id} className="flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-sm truncate" style={{ color: '#f0ede8' }}>{l.title || 'Untitled plan'}</p>
              <p className="text-xs" style={{ color: l.expired ? '#e8556a' : 'rgba(240,237,232,0.4)' }}>
                {l.expired ? 'Expired' : `Expires ${new Date(l.expiresAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`}
              </p>
            </div>
            {!l.expired && (
              <button className="text-xs px-3 py-1.5 rounded-full" style={btn} onClick={() => copy(l.id)}>
                {copiedId === l.id ? 'Copied' : 'Copy link'}
              </button>
            )}
            <button className="text-xs px-3 py-1.5 rounded-full" style={btn} disabled={busy === l.id} onClick={() => act(l.id, renewShareLink)}>
              {l.expired ? 'Reactivate' : 'Renew 90 days'}
            </button>
            <button className="text-xs px-3 py-1.5 rounded-full" style={{ color: '#e8556a', border: '1px solid rgba(232,85,106,0.3)' }}
              disabled={busy === l.id} onClick={() => act(l.id, revokeShareLink)}>
              Stop sharing
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
