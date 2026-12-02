import { useEffect, useState } from 'react';
import { ExclamationTriangleIcon, PlayIcon } from '@heroicons/react/24/outline';
import { authFetch } from '../../lib/api';

/** A speech row: the instruction names a recording (`audio:sinhaspeech/…#n` or `audio:custom/…`). */
export const isAudioRow = (instruction: string) => /^audio:(sinhaspeech|custom)\//.test(instruction.trim());

/**
 * ▶ Play for a speech row. The recording comes from `GET /datasets/items/{id}/audio` with the session's token, so it is
 * fetched as a blob and handed to an <audio> player (an <audio src> cannot send the Authorization header).
 */
export default function RowAudio({ itemId }: { itemId: number }) {
  const [src, setSrc] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);

  async function load() {
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch(`/datasets/items/${itemId}/audio`, { headers: { Accept: 'audio/*, application/json' } });
      if (!res.ok) {
        const body = await res.json().catch(() => null) as { message?: string } | null;
        throw new Error(body?.message ?? `The recording could not be loaded (error ${res.status}).`);
      }
      setSrc(URL.createObjectURL(await res.blob()));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The recording could not be loaded.');
    } finally {
      setBusy(false);
    }
  }

  if (src) {
    return (
      // eslint-disable-next-line jsx-a11y/media-has-caption -- a dataset clip; its transcript is the row's output
      <audio controls autoPlay src={src} className="mt-2 h-9 w-full max-w-xs" aria-label={`Recording of row ${itemId}`} />
    );
  }

  return (
    <span className="mt-1.5 flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); void load(); }}
        disabled={busy}
        className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-200 disabled:opacity-60 dark:bg-white/5 dark:text-slate-200 dark:ring-white/10 dark:hover:bg-white/10"
      >
        <PlayIcon className="size-3.5" aria-hidden="true" />
        {busy ? 'Loading…' : 'Play'}
      </button>
      {error && (
        <span role="alert" className="inline-flex items-center gap-1 text-xs text-red-600 dark:text-red-400">
          <ExclamationTriangleIcon className="size-3.5" aria-hidden="true" />{error}
        </span>
      )}
    </span>
  );
}
