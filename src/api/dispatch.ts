import { buildApiUrl, getApiBaseUrl } from '../config/api';
import { getLatestAuthSession } from '../lib/authStorage';
import type { AuthSession } from '../types/auth';
import type { DispatchGroup, DispatchProgress } from '../types/kitchenDisplay';
import { refreshSession } from './refreshSession';

type Target = DispatchGroup | 'all';
export type DispatchCommand = {
  requestId: string;
  billId: string;
  displayRef: string;
  occurredAt: string;
} & (
  | { action: 'send'; target: Exclude<Target, 'unmapped'>; billItemIds: string[] }
  | { action: 'repeat'; target: DispatchGroup }
  | { action: 'undo'; target: Target; undoOf: string }
);

type DispatchResponse =
  { ok: true; dispatch: DispatchProgress } | { ok: false; status: number; code: string };

// HTTP only. A failed request or token renewal must never re-trigger the pager.
export async function postDispatch(
  session: AuthSession,
  command: DispatchCommand
): Promise<DispatchResponse> {
  const body = JSON.stringify(command);
  const url = buildApiUrl(getApiBaseUrl(), '/api/kd/dispatch');
  const post = (tokens: AuthSession) =>
    fetch(url, {
      method: 'POST',
      body,
      headers: {
        Authorization: 'Bearer ' + tokens.accessToken,
        'Content-Type': 'application/json',
        'X-Kitchen-Request': '1',
      },
      signal: AbortSignal.timeout(12000),
    });
  const current = getLatestAuthSession(session);
  let response = await post(current);
  if (response.status === 401) {
    response = await post(await refreshSession(current));
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      code: typeof data?.code === 'string' ? data.code : 'dispatch_failed',
    };
  }
  const progress = data?.dispatch;
  if (
    data?.ok !== true ||
    !Number.isSafeInteger(progress?.revision) ||
    !progress.stamps ||
    !progress.covered ||
    !progress.remainingById ||
    !Number.isFinite(progress.remaining)
  ) {
    throw new Error('Invalid dispatch response');
  }
  return { ok: true, dispatch: progress };
}
