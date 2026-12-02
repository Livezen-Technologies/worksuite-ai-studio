// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const authFetch = vi.fn();
vi.mock('../../lib/api', () => ({ authFetch: (...a: unknown[]) => authFetch(...a) }));

import RowAudio, { isAudioRow } from './RowAudio';

beforeEach(() => {
  authFetch.mockReset();
  URL.createObjectURL = vi.fn(() => 'blob:clip-1');
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

describe('isAudioRow', () => {
  it('knows SinhaSpeech and custom recordings, nothing else', () => {
    expect(isAudioRow('audio:sinhaspeech/stratified_v6/train.parquet#0')).toBe(true);
    expect(isAudioRow('  audio:custom/batch-3/clip.wav')).toBe(true);
    expect(isAudioRow('audio:other/x.wav')).toBe(false);
    expect(isAudioRow('Translate this sentence')).toBe(false);
  });
});

describe('RowAudio', () => {
  it('fetches the row recording with the session and plays it', async () => {
    authFetch.mockResolvedValue(new Response(new Blob([new Uint8Array([82, 73, 70, 70])], { type: 'audio/wav' }), { status: 200 }));
    render(<RowAudio itemId={42} />);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    const audio = await screen.findByLabelText('Recording of row 42');
    expect(authFetch).toHaveBeenCalledWith('/datasets/items/42/audio', expect.objectContaining({ headers: { Accept: 'audio/*, application/json' } }));
    expect(audio.getAttribute('src')).toBe('blob:clip-1');
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
  });

  it('shows the server message when the recording cannot be read, and Play stays', async () => {
    authFetch.mockResolvedValue(new Response(JSON.stringify({ message: 'The speech service is not answering, so the recording cannot be read.' }), { status: 503 }));
    render(<RowAudio itemId={7} />);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'The speech service is not answering, so the recording cannot be read.');
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();
  });

  it('falls back to the status when the error has no message', async () => {
    authFetch.mockResolvedValue(new Response('nope', { status: 404 }));
    render(<RowAudio itemId={9} />);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('The recording could not be loaded (error 404).'));
  });

  it('does not open the row when Play is clicked', () => {
    authFetch.mockReturnValue(new Promise(() => {}));
    const onRow = vi.fn();
    render(<div onClick={onRow}><RowAudio itemId={1} /></div>);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(onRow).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Loading…' })).toHaveProperty('disabled', true);
  });
});
