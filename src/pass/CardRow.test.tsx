import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Demo from './Demo';
import { PassView } from './PassView';
import { demoBills } from './fixtures';

const button = (name: string) => screen.getByRole('button', { name });
const tap = (name: string) => fireEvent.click(button(name));
const now = Date.parse('2026-12-26T19:24:00Z');
const orders = demoBills(now, true);
const board = (bills = orders, device = 'pass-a') => (
  <PassView bills={bills} now={now} until={0} top={null} buzz={vi.fn()} device={device} />
);

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1888);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 220, 1)
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  history.replaceState(null, '', '/');
});

it('selects one cheque per crowded row without alerting or exposing any covered buzz controls', async () => {
  render(<Demo />);
  tap('Cards');
  const dine = within(screen.getByRole('region', { name: 'Mains' }));
  const takeaway = within(screen.getByRole('region', { name: 'Takeaway' }));
  expect(dine.getAllByRole('article')).toHaveLength(1);
  expect(takeaway.getAllByRole('article')).toHaveLength(1);
  expect(takeaway.getAllByRole('button', { name: 'Ready · takeaway' })).toHaveLength(1);
  const folded = dine.getByRole('button', { name: 'Bring Table 21 to front' });
  expect(within(folded).getByText('2 items').closest('.cardHead')).toHaveTextContent('Table 21');
  expect(within(folded).getByText('Waiting for starters')).toHaveClass('blocked');
  tap('Bring Table 21 to front');
  tap('Bring Takeaway 104 to front');
  expect(dine.getByText('Panang curry')).toBeVisible();
  expect(dine.getByRole('button', { name: 'Ready · mains' })).toBeDisabled();
  expect(takeaway.getByText('Peanut allergy')).toBeVisible();
  expect(screen.getByText('0 signals')).toBeVisible();
  await act(async () => {
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Starters' }))
        .getByRole('article', { name: 'Table 21' })
        .querySelector('button.buzz')!
    );
  });
  expect(screen.getByText('1 signal')).toBeVisible();
  expect(button('Undo · 21')).toBeVisible();
  tap('Stacks');
  expect(
    within(screen.getByRole('region', { name: 'Mains' })).getAllByRole('article')
  ).toHaveLength(6);
  expect(screen.getByText('1 signal')).toBeVisible();
});

it('keeps selection by bill through reordering and replaces a removed bill without calling', () => {
  const { rerender } = render(board());
  tap('Cards');
  tap('Bring Table 14 to front');
  const changed = orders.map((bill) =>
    bill.displayRef === '14'
      ? {
          ...bill,
          items: bill.items.map((item) => ({
            ...item,
            addedAt: new Date(now - 6000000).toISOString(),
          })),
        }
      : bill
  );
  rerender(board(changed));
  const mains = within(screen.getByRole('region', { name: 'Mains' }));
  expect(mains.getByRole('article', { name: 'Table 14' })).toBeVisible();
  rerender(board(orders.filter((bill) => bill.displayRef !== '14')));
  expect(mains.getByRole('article', { name: 'Table 6' })).toBeVisible();
  rerender(board(demoBills(now)));
  expect(screen.getAllByRole('article')).toHaveLength(12);
});

it('saves both choices for this display only, with demo settings kept separate', () => {
  const instance = render(board());
  tap('Cards');
  tap('Compact');
  instance.unmount();
  const restored = render(board());
  expect(button('Cards')).toHaveAttribute('aria-pressed', 'true');
  expect(button('Full contents')).toBeVisible();
  restored.unmount();
  const second = render(board(orders, 'pass-b'));
  expect(button('Stacks')).toHaveAttribute('aria-pressed', 'true');
  second.unmount();
  render(<Demo />);
  expect(button('Stacks')).toHaveAttribute('aria-pressed', 'true');
  expect(button('Compact')).toBeVisible();
});
it('allows a direct demo preview and remembers an explicit change across demo resets', () => {
  history.replaceState(null, '', '/pass/demo?service=busy&layout=cards');
  render(<Demo />);
  expect(button('Cards')).toHaveAttribute('aria-pressed', 'true');
  tap('Stacks');
  tap('Reset');
  expect(button('Stacks')).toHaveAttribute('aria-pressed', 'true');
  expect(location.search).toContain('service=busy');
});
it('falls back to session choices if local preferences are unavailable', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  render(board());
  tap('Cards');
  tap('Bring Table 21 to front');
  expect(
    within(screen.getByRole('region', { name: 'Mains' })).getByRole('article', { name: 'Table 21' })
  ).toBeVisible();
});

it('previews light themes and keeps display preferences separate from the demo', () => {
  const theme = () => screen.getByRole('combobox', { name: 'Pass theme' });
  const display = render(board());
  expect(theme()).toHaveValue('night');
  fireEvent.change(theme(), { target: { value: 'sage' } });
  display.unmount();
  const again = render(board());
  expect(theme()).toHaveValue('sage');
  again.unmount();
  history.replaceState(null, '', '/pass/demo?theme=sky&layout=cards');
  render(<Demo />);
  expect(theme()).toHaveValue('sky');
  fireEvent.change(theme(), { target: { value: 'paper' } });
  tap('Reset');
  expect(theme()).toHaveValue('paper');
  expect(location.search).toContain('theme=paper');
  expect(button('Cards')).toHaveAttribute('aria-pressed', 'true');
});
