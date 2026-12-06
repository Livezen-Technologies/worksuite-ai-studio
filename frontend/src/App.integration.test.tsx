import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from './lib/auth';
import { ToastProvider } from './components/ui';
import { App } from './App';

/**
 * The signed-in app on WorkSuite UI 0.3.0 against a fake AI Studio API (fetch stubbed): the session is restored from
 * the HttpOnly cookie (POST /api/auth/refresh), /api/auth/profile names the person, and the shell's navigation opens real pages.
 */
const EMPTY = { rows: [], total: 0, page: 1, per_page: 20, allocations: [], jobs: [], nodes: [], counts: { datasets: 0, jobs: 0, running: 0 } };

function fakeApi(user: Record<string, unknown>) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const u = new URL(String(input), 'http://studio.test');
    calls.push(u.pathname);
    if (u.host !== 'studio.test') return new Response('{}', { status: 404 });
    const data = u.pathname === '/api/auth/profile' ? { user } : EMPTY;
    return new Response(JSON.stringify({ status: 'success', data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));
  return calls;
}

function renderApp(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          <AuthProvider>
            <App />
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => localStorage.setItem('aistudio.session', '1')); // the session itself is HttpOnly cookies (fake API)
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('AI Studio on WorkSuite UI (integration)', () => {
  it('customer journey: My Workspace → My Datasets through the shell, no billing card', async () => {
    const calls = fakeApi({ id: 2, name: 'Cara Customer', email: 'cara@example.com', role: 'customer', permissions: ['portal.use'] });
    renderApp('/portal');
    expect(await screen.findByRole('heading', { name: /my workspace/i })).toBeTruthy();
    expect(calls).toContain('/api/portal/overview');
    const link = (await screen.findAllByRole('link', { name: 'My Datasets' }))[0]!;
    fireEvent.click(link);
    await vi.waitFor(() => expect(calls).toContain('/api/portal/datasets'));
    expect(screen.queryByText(/manage plan|upgrade/i)).toBeNull();
  });
  it('staff: Settings at the rail foot opens the real settings page', async () => {
    const calls = fakeApi({ id: 1, name: 'Ada Admin', email: 'ada@example.com', role: 'super_admin', permissions: [] });
    renderApp('/servers');
    const settings = (await screen.findAllByRole('link', { name: /settings/i })).find((a) => a.getAttribute('href') === '/settings')!;
    fireEvent.click(settings);
    await vi.waitFor(() => expect(calls.some((c) => c.startsWith('/api/settings'))).toBe(true));
  });
});
