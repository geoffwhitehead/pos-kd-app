import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { App } from '../app/App';

it('mounts the Pass demo without a session, live API, or serial access', async () => {
  const original = location.pathname;
  const fetch = vi.fn();
  const serial = { requestPort: vi.fn(), getPorts: vi.fn() };
  const prior = Object.getOwnPropertyDescriptor(navigator, 'serial');
  try {
    vi.stubGlobal('fetch', fetch);
    Object.defineProperty(navigator, 'serial', { value: serial, configurable: true });
    history.replaceState(null, '', '/pass/demo?service=quiet');
    render(<App />);
    // The route loads the demo bundle through React.lazy on first mount.
    await screen.findByRole('heading', { name: 'Pass' }, { timeout: 3500 });
    fireEvent.click(
      within(screen.getByRole('article', { name: 'Takeaway 104' })).getByRole('button', {
        name: 'Ready · takeaway',
      })
    );
    await screen.findByText('1 signal');
    fireEvent.click(screen.getByText('Kitchen & FOH'));
    expect(screen.getByRole('heading', { name: 'Ready / hot holding · 2' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Kitchen · 29 dishes' })).toBeVisible();
    expect(fetch).not.toHaveBeenCalled();
    expect(serial.requestPort).not.toHaveBeenCalled();
    expect(serial.getPorts).not.toHaveBeenCalled();
  } finally {
    history.replaceState(null, '', original);
    vi.unstubAllGlobals();
    if (prior) {
      Object.defineProperty(navigator, 'serial', prior);
    } else {
      Reflect.deleteProperty(navigator, 'serial');
    }
  }
});
