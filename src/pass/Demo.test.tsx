import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Demo from './Demo';
import { FakePager, GroupAlert } from './pager';

const showDialog = HTMLDialogElement.prototype.showModal;
const closeDialog = HTMLDialogElement.prototype.close;
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.useFakeTimers({ now: Date.parse('2026-12-26T19:24:00Z') });
});
afterEach(() => {
  HTMLDialogElement.prototype.showModal = showDialog;
  HTMLDialogElement.prototype.close = closeDialog;
  localStorage.removeItem('kd.pass.demo');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const button = (name: string) => screen.getByRole('button', { name });
const lane = (name: string) => within(screen.getByRole('region', { name }));
const table = (name: string, queue = 'Takeaway') =>
  within(lane(queue).getByRole('article', { name }));
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el);
  });
};
const tick = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

describe('fixture-only pass screen', () => {
  it('progresses present courses, keeps instructions in compact mode and supports undo', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    render(<Demo />);
    fireEvent.click(button('Quiet'));
    const onTable = (name: string) =>
      table(
        'Table 12',
        name.includes('mains') ? 'Mains' : name.includes('desserts') ? 'Desserts' : 'Starters'
      ).getByRole('button', { name });
    expect(onTable('Ready · mains')).toBeDisabled();
    expect(onTable('Ready · starters')).toHaveTextContent('Ready');
    expect(onTable('Ready · starters').querySelector('svg')).toBeInTheDocument();
    expect(button('All ready').querySelector('svg')).toBeInTheDocument();
    expect(onTable('Ready · desserts')).toBeDisabled();
    await click(button('Compact'));
    expect(screen.getByText('Peanut allergy')).toBeVisible();
    expect(table('Table 12', 'Mains').getByText('No fish sauce')).toBeVisible();
    await click(onTable('Ready · starters'));
    expect(onTable('Ready · mains')).toBeEnabled();
    expect(table('Table 12', 'Desserts').getByText('Waiting for mains')).toHaveClass('blocked');
    expect(table('Table 12', 'Mains').getByText('Awaiting call')).not.toHaveClass('blocked');
    expect(onTable('Buzz starters again')).toBeDisabled();
    await click(button('Undo · 12'));
    expect(onTable('Ready · mains')).toBeDisabled();
    expect(screen.getByText('1 signal')).toBeVisible();
    expect(fetch).not.toHaveBeenCalled();
  });
  it('shares one page, unlocks the repeat, reopens additions and drops paid orders', async () => {
    render(<Demo />);
    fireEvent.click(button('Quiet'));
    await click(button('All ready'));
    await click(table('Takeaway 104').getByRole('button', { name: 'Ready · takeaway' }));
    expect(screen.getByText('1 signal')).toBeVisible();
    tick(4999);
    expect(button('Buzz takeaway again')).toBeDisabled();
    tick(1);
    await click(button('Buzz takeaway again'));
    expect(screen.getByText('2 signals')).toBeVisible();
    tick(295000);
    expect(screen.queryByRole('article', { name: 'Takeaway 104' })).toBeNull();
    await click(button('Recently buzzed'));
    const drawer = within(screen.getByRole('dialog'));
    expect(drawer.getByText('Since made 5m')).toBeVisible();
    await click(button('Pay #104'));
    expect(screen.queryByRole('article', { name: 'Takeaway 104' })).toBeNull();
    tick(30000);
    expect(screen.queryByRole('dialog')).toBeNull();
    await click(button('Add starter · 12'));
    expect(table('Table 12', 'Starters').getByText('Spring rolls')).toBeVisible();
  });
  it('shares failures but never treats an uncertain attempt as an active call', async () => {
    const pager = new FakePager('unknown');
    const alert = new GroupAlert(pager);
    expect(await Promise.all([alert.request('a', false), alert.request('b', false)])).toEqual([
      'unknown',
      'unknown',
    ]);
    expect(alert.until).toBe(0);
    expect(pager.attempts).toEqual(['a']);
    pager.result = 'accepted';
    expect(await alert.request('c', false)).toBe('accepted');
    expect(await alert.request('d', true)).toBe('failed');
    expect(pager.attempts).toEqual(['a', 'c']);
  });
});

it('keeps eat-in and takeaway cheques in distinct named rows with readable prep notes', () => {
  render(<Demo />);
  fireEvent.click(button('Quiet'));
  const eatIn = within(screen.getByRole('region', { name: 'Eat in' }));
  const collection = within(screen.getByRole('region', { name: 'Takeaway' }));
  expect(eatIn.getAllByRole('article', { name: 'Table 12' })).toHaveLength(3);
  expect(table('Table 12', 'Starters').queryByText('Green curry')).toBeNull();
  expect(table('Table 12', 'Mains').getByText('Green curry')).toBeVisible();
  expect(table('Table 12', 'Desserts').getByText('Mango sticky rice')).toBeVisible();
  expect(eatIn.queryByRole('article', { name: 'Takeaway 104' })).toBeNull();
  expect(collection.getByRole('article', { name: 'Takeaway 104' })).toBeVisible();
  expect(collection.getByText('Peanut allergy')).toBeVisible();
  expect(collection.queryByRole('button', { name: 'Ready · mains' })).toBeNull();
});

it('starts busy, switches to quiet service and resets the selected demo without calling', async () => {
  render(<Demo />);
  const eatIn = () => lane('Mains');
  expect(button('Busy service')).toHaveAttribute('aria-pressed', 'true');
  expect(eatIn().getAllByRole('article')).toHaveLength(14);
  await click(button('Quiet'));
  expect(eatIn().getAllByRole('article')).toHaveLength(5);
  await click(button('Reset'));
  expect(eatIn().getAllByRole('article')).toHaveLength(5);
  await click(button('Busy service'));
  expect(eatIn().getAllByRole('article')).toHaveLength(14);
  expect(screen.getByText('0 signals')).toBeVisible();
});

it('opens the full stacked order without paging, then returns to the board after a call', async () => {
  const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1888);
  const ruler = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(0, 0, 220, 1));
  try {
    render(<Demo />);
    const eatIn = lane('Mains');
    expect(eatIn.getAllByRole('article')).toHaveLength(6);
    expect(eatIn.getByText(/8 stacked/)).toBeVisible();
    await click(button('Compact'));
    await click(eatIn.getByRole('button', { name: /Table 21 / }));
    const details = within(screen.getByRole('dialog'));
    expect(details.getByText('Chicken dumplings')).toBeVisible();
    expect(screen.getByText('0 signals')).toBeVisible();
    await click(details.getByRole('button', { name: 'Ready · starters' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('1 signal')).toBeVisible();
    expect(table('Table 21', 'Starters').getByText('✓ Sent')).toBeVisible();
    await click(button('Undo · 21'));
    expect(
      eatIn.getByRole('button', { name: /Table 21 2 items Waiting for starters/ })
    ).toBeVisible();
  } finally {
    width.mockRestore();
    ruler.mockRestore();
  }
});

it('opens partial cheques from the side, only allows repeat calls and groups one row per bill', async () => {
  render(<Demo />);
  fireEvent.click(button('Quiet'));
  expect(screen.getByRole('heading', { name: 'Pass' })).toBeVisible();
  await click(table('Table 12', 'Starters').getByRole('button', { name: 'Ready · starters' }));
  await click(button('Recently buzzed'));
  const drawer = within(screen.getByRole('dialog', { name: 'Recently buzzed' }));
  const bill = within(drawer.getByRole('article', { name: 'Table 12' }));
  expect(bill.getByText('Green curry')).toBeVisible();
  expect(bill.queryByRole('button', { name: 'Ready · mains' })).toBeNull();
  expect(bill.getByRole('button', { name: 'Buzz starters again' })).toBeDisabled();
  tick(5000);
  await click(bill.getByRole('button', { name: 'Buzz starters again' }));
  expect(screen.getByText('2 signals')).toBeVisible();
  expect(drawer.getAllByRole('article', { name: 'Table 12' })).toHaveLength(1);
  await click(button('Close ×'));
  expect(table('Table 12', 'Mains').getByRole('button', { name: 'Ready · mains' })).toBeEnabled();
});

it('releases the dessert column after the repeat window and restores it for a new cheque', async () => {
  render(<Demo />);
  await click(button('Quiet'));
  await click(button('All ready'));
  await click(table('Table 23', 'Desserts').getByRole('button', { name: 'Ready · desserts' }));
  expect(lane('Desserts').getAllByRole('article')).toHaveLength(2);
  await click(button('+5 min'));
  expect(screen.queryByRole('region', { name: 'Desserts' })).toBeNull();
  await click(button('+ Starters'));
  expect(table('Table 24', 'Starters').getByText('Chicken satay')).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Desserts' })).toBeNull();
  await click(button('+ Desserts'));
  expect(table('Table 25', 'Desserts').getByText('Mango sticky rice')).toBeVisible();
  expect(screen.getByText('1 signal')).toBeVisible();
});

it('dismisses cheque details without calling or changing course progress', async () => {
  render(<Demo />);
  await click(button('Quiet'));
  const open = () =>
    click(
      table('Table 12', 'Desserts').getByRole('button', { name: 'View full cheque for Table 12' })
    );
  const details = () => screen.getByRole('dialog', { name: 'Cheque details' });
  await open();
  expect(within(details()).getByText('No fish sauce')).toBeVisible();
  const reasons = within(details()).getAllByText('Waiting for starters');
  expect(reasons).toHaveLength(2);
  reasons.forEach((reason) => expect(reason).toHaveClass('blocked'));
  await click(within(details()).getByRole('button', { name: 'Close cheque ×' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  await open();
  await click(details());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(table('Table 12', 'Mains').getByRole('button', { name: 'Ready · mains' })).toBeDisabled();
  expect(screen.getByText('0 signals')).toBeVisible();
});

it('shows runner destinations until expiry, including repeat calls from history, undo and payment', async () => {
  render(<Demo />);
  await click(button('Quiet'));
  const runners = () => screen.queryByRole('complementary', { name: 'Runner calls' });
  await click(button('+5 min'));
  expect(runners()).toBeNull();
  await click(table('Table 12', 'Starters').getByRole('button', { name: 'Ready · starters' }));
  expect(runners()).toHaveTextContent('Table12Starters5:00');
  await click(button('Undo · 12'));
  expect(runners()).toBeNull();
  await click(table('Takeaway 104').getByRole('button', { name: 'Ready · takeaway' }));
  expect(runners()).toHaveTextContent('#104');
  tick(299000);
  expect(runners()).toHaveTextContent('0:01');
  await click(button('Buzz takeaway again'));
  tick(1000);
  expect(screen.queryByRole('article', { name: 'Takeaway 104' })).toBeNull();
  expect(runners()).toHaveTextContent('4:59');
  tick(299000);
  expect(runners()).toBeNull();
  await click(button('Recently buzzed'));
  const drawer = within(screen.getByRole('dialog'));
  const target = within(drawer.getByRole('article', { name: 'Takeaway 104' }));
  await click(target.getByRole('button', { name: 'Buzz takeaway again' }));
  await click(button('Close ×'));
  expect(runners()).toHaveTextContent('#104');
  await click(button('Pay #104'));
  expect(runners()).toBeNull();
});
