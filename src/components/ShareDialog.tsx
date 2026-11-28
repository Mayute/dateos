import { useState } from 'react';
import { X, Link as LinkIcon, Check } from 'lucide-react';
import type { DatePlan } from '../types';
import { createShareLink, shareUrl } from '../lib/userStore';

interface Props {
  plan: DatePlan;
  city: string;
  occasion: string;
  onClose: () => void;
}

// Asks before publishing, then creates the link and copies it (or opens the phone's share sheet).
export default function ShareDialog({ plan, city, occasion, onClose }: Props) {
  const [state, setState] = useState<'confirm' | 'working' | 'done' | 'error'>('confirm');
  const [url, setUrl] = useState('');
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);

  async function create() {
    setState('working');
    try {
      const { id } = await createShareLink(plan, city, occasion);
      const link = shareUrl(id);
      setUrl(link);
      try { await navigator.clipboard.writeText(link); setCopied(true); } catch { /* user can copy by hand */ }
      setState('done');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not create a share link.');
      setState('error');
    }
  }

  async function copyAgain() {
    try { await navigator.clipboard.writeText(url); setCopied(true); } catch { /* ignore */ }
  }

  async function nativeShare() {
    try {
      await navigator.share({ title: plan.title || 'A date night plan', text: 'Check out this date night plan 🌹', url });
    } catch { /* cancelled */ }
  }

  const font = { fontFamily: 'Outfit, sans-serif' };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-6" style={{ background: 'rgba(0,0,0,0.7)' }} onClick={onClose}>
      <div className="relative w-full max-w-md rounded-2xl p-7" style={{ background: '#13131a', border: '1px solid rgba(240,237,232,0.1)', ...font }} onClick={e => e.stopPropagation()}>
        <button onClick={onClose} className="absolute top-4 right-4" style={{ color: 'rgba(240,237,232,0.4)' }} aria-label="Close"><X size={18} /></button>

        {state === 'confirm' && (
          <>
            <h2 className="font-serif text-2xl font-medium mb-3" style={{ color: '#f0ede8' }}>Share this plan?</h2>
            <p className="text-sm mb-2" style={{ color: 'rgba(240,237,232,0.65)' }}>
              Anyone with the link can see this plan, the city and the occasion. They cannot see your email, your name or what you typed into the form.
            </p>
            <p className="text-sm mb-6" style={{ color: 'rgba(240,237,232,0.5)' }}>
              The link works for 90 days. You can switch it off any time from your Saved Plans page.
            </p>
            <button onClick={create} className="btn-rose text-sm px-6 py-3 w-full">Create link</button>
          </>
        )}

        {state === 'working' && (
          <p className="text-sm text-center py-6" style={{ color: 'rgba(240,237,232,0.6)' }}>Creating your link…</p>
        )}

        {state === 'done' && (
          <>
            <h2 className="font-serif text-2xl font-medium mb-3" style={{ color: '#f0ede8' }}>
              {copied ? 'Link copied' : 'Your link is ready'}
            </h2>
            <input readOnly value={url} onFocus={e => e.currentTarget.select()}
              className="w-full text-sm px-3 py-2 rounded-lg mb-4"
              style={{ background: '#0c0c10', color: '#f0ede8', border: '1px solid rgba(240,237,232,0.12)' }} />
            <div className="flex gap-2">
              <button onClick={copyAgain} className="flex-1 flex items-center justify-center gap-2 text-sm px-4 py-2.5 rounded-full"
                style={{ color: '#f0ede8', border: '1px solid rgba(240,237,232,0.15)' }}>
                {copied ? <Check size={14} /> : <LinkIcon size={14} />} Copy
              </button>
              {typeof navigator !== 'undefined' && 'share' in navigator && (
                <button onClick={nativeShare} className="flex-1 btn-rose text-sm px-4 py-2.5">Share</button>
              )}
            </div>
          </>
        )}

        {state === 'error' && (
          <>
            <h2 className="font-serif text-2xl font-medium mb-3" style={{ color: '#f0ede8' }}>Could not create the link</h2>
            <p className="text-sm mb-5" style={{ color: 'rgba(240,237,232,0.6)' }}>{message}</p>
            <button onClick={() => setState('confirm')} className="btn-rose text-sm px-6 py-3 w-full">Try again</button>
          </>
        )}
      </div>
    </div>
  );
}
