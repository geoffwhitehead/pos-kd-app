import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Demo from './Demo';
import { FakePager, GroupAlert } from './pager';

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-26T19:24:00Z') });
});
afterEach(() => {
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
  const eatIn = within(screen.getByRole('region', { name: 'Eat in' }));
  const collection = within(screen.getByRole('region', { name: 'Takeaway' }));
  expect(eatIn.getByRole('article', { name: 'Table 12' })).toBeVisible();
  expect(eatIn.queryByRole('article', { name: 'Takeaway 104' })).toBeNull();
  expect(collection.getByRole('article', { name: 'Takeaway 104' })).toBeVisible();
  expect(collection.getByText('Peanut allergy')).toBeVisible();
  expect(collection.queryByRole('button', { name: 'Buzz mains' })).toBeNull();
});
