import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Demo from './Demo';
import { FakePager, GroupAlert } from './pager';

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-26T19:24:00Z') });
});
afterEach(() => {
  localStorage.removeItem('kd.pass.demo');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const button = (name: string) => screen.getByRole('button', { name });
const table = (name: string) => within(screen.getByRole('article', { name }));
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
    const twelve = table('Table 12');
    const onTable = (name: string) => twelve.getByRole('button', { name });
    expect(onTable('Buzz mains')).toBeDisabled();
    expect(onTable('Buzz desserts')).toBeDisabled();
    await click(button('Compact'));
    expect(screen.getByText('Peanut allergy')).toBeVisible();
    expect(twelve.getByText('No fish sauce')).toBeVisible();
    await click(onTable('Buzz starters'));
    expect(onTable('Buzz mains')).toBeEnabled();
    expect(onTable('Buzz starters again')).toBeDisabled();
    await click(button('Undo · 12'));
    expect(onTable('Buzz mains')).toBeDisabled();
    expect(screen.getByText('1 signal')).toBeVisible();
    expect(fetch).not.toHaveBeenCalled();
  });
  it('shares one page, unlocks the repeat, reopens additions and drops paid orders', async () => {
    render(<Demo />);
    fireEvent.click(button('Quiet'));
    await click(button('Buzz all'));
    await click(table('Takeaway 104').getByRole('button', { name: 'Made & buzz' }));
    expect(screen.getByText('1 signal')).toBeVisible();
    tick(4999);
    expect(button('Buzz takeaway again')).toBeDisabled();
    tick(1);
    await click(button('Buzz takeaway again'));
    expect(screen.getByText('2 signals')).toBeVisible();
    tick(295000);
    expect(screen.queryByRole('article', { name: 'Takeaway 104' })).toBeNull();
    await click(button('Recent cheques · 4'));
    expect(table('Takeaway 104').getByText('Since made 5m')).toBeVisible();
    await click(button('Pay #104'));
    expect(screen.queryByRole('article', { name: 'Takeaway 104' })).toBeNull();
    tick(30000);
    expect(button('Recent cheques · 3')).toBeVisible();
    await click(button('Add starter · 12'));
    expect(table('Table 12').getByText('Spring rolls')).toBeVisible();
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
  expect(eatIn.getByRole('article', { name: 'Table 12' })).toBeVisible();
  expect(eatIn.queryByRole('article', { name: 'Takeaway 104' })).toBeNull();
  expect(collection.getByRole('article', { name: 'Takeaway 104' })).toBeVisible();
  expect(collection.getByText('Peanut allergy')).toBeVisible();
  expect(collection.queryByRole('button', { name: 'Buzz mains' })).toBeNull();
});

it('starts busy, switches to quiet service and resets the selected demo without calling', async () => {
  render(<Demo />);
  const eatIn = () => within(screen.getByRole('region', { name: 'Eat in' }));
  expect(button('Busy service')).toHaveAttribute('aria-pressed', 'true');
  expect(eatIn().getAllByRole('article')).toHaveLength(16);
  await click(button('Quiet'));
  expect(eatIn().getAllByRole('article')).toHaveLength(6);
  await click(button('Reset'));
  expect(eatIn().getAllByRole('article')).toHaveLength(6);
  await click(button('Busy service'));
  expect(eatIn().getAllByRole('article')).toHaveLength(16);
  expect(screen.getByText('0 signals')).toBeVisible();
});

it('opens the full stacked order without paging, then returns to the board after a call', async () => {
  const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1888);
  const ruler = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(0, 0, 220, 1));
  const show = HTMLDialogElement.prototype.showModal;
  const close = HTMLDialogElement.prototype.close;
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  try {
    render(<Demo />);
    const eatIn = within(screen.getByRole('region', { name: 'Eat in' }));
    expect(eatIn.getAllByRole('article')).toHaveLength(6);
    expect(eatIn.getByText(/10 stacked/)).toBeVisible();
    await click(button('Compact'));
    await click(eatIn.getByRole('button', { name: /Table 21 / }));
    const details = within(screen.getByRole('dialog'));
    expect(details.getByText('Chicken dumplings')).toBeVisible();
    expect(screen.getByText('0 signals')).toBeVisible();
    await click(details.getByRole('button', { name: 'Buzz starters' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('1 signal')).toBeVisible();
    expect(eatIn.getByRole('button', { name: /Table 21 Starters sent/ })).toBeVisible();
    await click(button('Undo · 21'));
    expect(eatIn.getByRole('button', { name: /Table 21 Opened/ })).toBeVisible();
  } finally {
    width.mockRestore();
    ruler.mockRestore();
    HTMLDialogElement.prototype.showModal = show;
    HTMLDialogElement.prototype.close = close;
  }
});
