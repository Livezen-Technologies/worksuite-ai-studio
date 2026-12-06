import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { User } from '../lib/auth';

let user: User | null = null;
vi.mock('../lib/auth', () => ({
  useAuth: () => ({ user, can: (p: string) => (user?.permissions ?? []).includes(p), signOut: () => {} }),
}));
vi.mock('../lib/api', () => ({ get: vi.fn().mockResolvedValue({ rows: [] }), post: vi.fn().mockResolvedValue(null) }));

const { AppShell } = await import('./AppShell');

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="*" element={<p>page body</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(cleanup);

describe('AppShell (WorkSuite UI 0.3.0)', () => {
  it('staff: Admin badge, the sections, Settings at the rail foot, no billing card', async () => {
    user = { id: 1, name: 'Ada Admin', email: 'ada@example.com', role: 'super_admin', permissions: ['dashboard.view', 'servers.view', 'settings.view', 'users.view'] };
    renderAt('/servers');
    expect(await screen.findByText('page body')).toBeTruthy();
    expect(screen.getAllByText('Admin').length).toBeGreaterThan(0);
    const settings = screen.getAllByRole('link', { name: /settings/i }).find((a) => a.getAttribute('href') === '/settings');
    expect(settings).toBeTruthy();
    expect(screen.queryByText(/manage plan|upgrade/i)).toBeNull();
    expect(document.querySelector('[data-billing-card], .ws-billing-card')).toBeNull();
  });
  it('customer: Console badge, only My Workspace and AI pages, no billing card (no plan API)', async () => {
    user = { id: 2, name: 'Cara Customer', email: 'cara@example.com', role: 'customer', permissions: ['portal.use', 'chat.use'] };
    renderAt('/portal');
    expect(await screen.findByText('page body')).toBeTruthy();
    expect(screen.getAllByText('Console').length).toBeGreaterThan(0);
    const nav = screen.getAllByRole('navigation')[0]!;
    expect(within(nav).queryByText('Infra')).toBeNull();
    expect(screen.queryByText(/manage plan|upgrade/i)).toBeNull();
  });
});
