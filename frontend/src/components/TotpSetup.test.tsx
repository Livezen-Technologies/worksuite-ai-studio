// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import qrcode from 'qrcode-generator';
import { RecoveryCodesPanel, TotpQr, TotpSetup, type TotpSetupError } from './TotpSetup';
import { clockOffset, groupKey, qrPath, secondsLeft } from '../lib/totp';

const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const URI = `otpauth://totp/WorkSuite%3Aowner%40example.com?secret=${SECRET}&issuer=WorkSuite&algorithm=SHA1&digits=6&period=30`;

afterEach(cleanup);

function setup(over: Partial<Parameters<typeof TotpSetup>[0]> = {}) {
  const props = {
    secret: SECRET,
    uri: URI,
    account: 'owner@example.com',
    offsetMs: 0,
    code: '',
    onCode: vi.fn(),
    onSubmit: vi.fn(),
    onRestart: vi.fn(),
    onBack: vi.fn(),
    busy: false,
    restarting: false,
    error: null as TotpSetupError,
    ...over,
  };
  return { props, ...render(<TotpSetup {...props} />) };
}

describe('the QR code', () => {
  it('encodes exactly the otpauth URI, module for module', () => {
    const { container } = render(<TotpQr uri={URI} />);
    const q = qrcode(0, 'M');
    q.addData(URI, 'Byte');
    q.make();
    const n = q.getModuleCount();
    const path = container.querySelector('[data-testid="qr-modules"]')!.getAttribute('d')!;
    const dark = new Set(path.split('M').filter(Boolean).map((m) => m.split('h')[0]));
    let count = 0;
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) {
        expect(dark.has(`${c + 4} ${r + 4}`)).toBe(q.isDark(r, c));
        if (q.isDark(r, c)) count++;
      }
    expect(dark.size).toBe(count);
    expect(container.querySelector('svg')!.getAttribute('viewBox')).toBe(`0 0 ${n + 8} ${n + 8}`);
    expect(screen.getByRole('img', { name: /qr code/i })).toBeTruthy();
  });

  it('changes when the URI does (a new key draws a new code)', () => {
    expect(qrPath(URI).d).not.toBe(qrPath(URI.replace(SECRET, 'KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLU')).d);
  });

  it('keeps the deep link for phones and names WorkSuite and the account', () => {
    setup();
    expect(screen.getByRole('link', { name: /open in authenticator app/i }).getAttribute('href')).toBe(URI);
    expect(screen.getByText('WorkSuite').tagName).toBe('B');
    expect(screen.getAllByText('owner@example.com').length).toBeGreaterThan(0);
  });
});

describe('the stepper and the key', () => {
  it('shows the three steps and the recommended apps', () => {
    setup();
    for (const t of ['Install an authenticator app', 'Scan the QR code', 'Enter the 6-digit code']) expect(screen.getByRole('heading', { name: new RegExp(t) })).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Recommended apps' }).textContent).toContain('Google Authenticator');
  });

  it('hides the key behind "Can’t scan?", grouped in fours, and copies it whole', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    const { container } = setup();
    const details = container.querySelector('details')!;
    expect(details.open).toBe(false);
    fireEvent.click(screen.getByText(/can’t scan\? enter the key instead/i));
    expect(details.open).toBe(true);
    expect(screen.getByTestId('setup-key').textContent).toBe('JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP');
    fireEvent.click(screen.getByRole('button', { name: 'Copy key' }));
    expect(writeText).toHaveBeenCalledWith(SECRET);
  });
});

describe('the code', () => {
  it('uses six boxes that act as one one-time-code field', () => {
    setup();
    const boxes = screen.getAllByLabelText(/digit \d of 6/i);
    expect(boxes).toHaveLength(6);
    expect(boxes[0].getAttribute('autocomplete')).toBe('one-time-code');
    for (const b of boxes) expect(b.getAttribute('inputmode')).toBe('numeric');
  });

  it('sends itself when a pasted code fills the boxes', () => {
    const { props } = setup();
    fireEvent.paste(screen.getAllByLabelText(/digit \d of 6/i)[0], { clipboardData: { getData: () => '123 456' } });
    expect(props.onCode).toHaveBeenLastCalledWith('123456');
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
    expect(props.onSubmit).toHaveBeenCalledWith('123456');
  });

  it('does not send a partial code, nor while a check is running', () => {
    const { props } = setup();
    fireEvent.paste(screen.getAllByLabelText(/digit \d of 6/i)[0], { clipboardData: { getData: () => '1234' } });
    expect(props.onSubmit).not.toHaveBeenCalled();
    cleanup();
    const busy = setup({ busy: true });
    fireEvent.paste(screen.getAllByLabelText(/digit \d of 6/i)[0], { clipboardData: { getData: () => '123456' } });
    expect(busy.props.onSubmit).not.toHaveBeenCalled();
  });

  it('explains a wrong code with the clock, as an alert', () => {
    setup({ error: { message: 'That code did not match.', kind: 'code' } });
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Set Automatically');
    expect(alert.textContent).toMatch(/Our time now: \d/);
    for (const b of screen.getAllByLabelText(/digit \d of 6/i)) expect(b.getAttribute('aria-invalid')).toBe('true');
  });

  it('offers a new key when the old one was replaced', () => {
    const { props } = setup({ error: { message: 'This set-up key was replaced or has expired.', kind: 'expired' } });
    fireEvent.click(screen.getByRole('button', { name: 'Get a new key' }));
    expect(props.onRestart).toHaveBeenCalledTimes(1);
  });

  it('shows the 30 s window on the server clock', () => {
    setup({ offsetMs: 0 });
    expect(screen.getByTestId('countdown').textContent).toMatch(/^New code in ([1-9]|[12]\d|30) s$/);
    expect(secondsLeft(Date.UTC(2026, 0, 1, 0, 0, 0), 0)).toBe(30);
    expect(secondsLeft(Date.UTC(2026, 0, 1, 0, 0, 25), 0)).toBe(5);
    expect(secondsLeft(Date.UTC(2026, 0, 1, 0, 0, 25), 10_000)).toBe(25); // server 10 s ahead
    expect(clockOffset(1_000, 400_000)).toBe(600_000);
    expect(clockOffset(undefined)).toBe(0);
  });
});

describe('start over', () => {
  it('asks for a new key and says the old one is dead', () => {
    const { props } = setup({ renewed: true });
    fireEvent.click(screen.getByRole('button', { name: /start over · get a new key/i }));
    expect(props.onRestart).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/old one no longer works/i)).toBeTruthy();
  });
});

describe('recovery codes', () => {
  it('needs "I saved these" before going on, and copies them', () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    const onContinue = vi.fn();
    render(<RecoveryCodesPanel codes={['aaaaa-bbbbb', 'ccccc-ddddd']} onContinue={onContinue} />);
    const go = screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Copy codes' }));
    expect(writeText).toHaveBeenCalledWith('aaaaa-bbbbb\nccccc-ddddd');
    fireEvent.click(screen.getByLabelText(/i saved these codes/i));
    expect(go.disabled).toBe(false);
    fireEvent.click(go);
    expect(onContinue).toHaveBeenCalled();
  });
});

describe('helpers', () => {
  it('groups a key in fours', () => expect(groupKey('ABCDEFGHIJ')).toBe('ABCD EFGH IJ'));
});
