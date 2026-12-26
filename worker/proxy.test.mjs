import { describe, expect, it, vi } from "vitest";
import { proxyApi } from "./index.mjs";
const env = {
  POS_API_ORIGIN: "https://api.example.com",
  ORGANIZATION_ID: "restaurant",
};
function request(path, options = {}) {
  return new Request(`https://kitchen.example.com${path}`, {
    ...options,
    headers: { "X-Kitchen-Request": "1", ...options.headers },
  });
}

describe("kitchen API proxy", () => {
  it("forwards board credentials without cookies or tenant headers and disables caching", async () => {
    const upstream = vi
      .fn()
      .mockResolvedValue(Response.json({ boardRows: [] }));
    const response = await proxyApi(
      request("/api/kd/board/diary", {
        headers: {
          Authorization: "Bearer test",
          Cookie: "staff=secret",
          "X-Organization-Id": "other",
        },
      }),
      env,
      upstream,
    );
    const [url, options] = upstream.mock.calls[0];
    expect(url.href).toBe("https://api.example.com/api/kd/board/diary");
    expect(options.headers.get("authorization")).toBe("Bearer test");
    expect(options.headers.has("cookie")).toBe(false);
    expect(options.headers.has("x-organization-id")).toBe(false);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
  it("restricts display heartbeats to status fields and keeps management private", async () => {
    const upstream = vi.fn().mockResolvedValue(Response.json({ view: "orders" }));
    const status = { slot: "orders", view: "orders", version: "bundle.js", lastUpdate: null };
    await proxyApi(request("/api/kd/screen", {
      method: "POST",
      body: JSON.stringify({ ...status, settings: { target: 20 }, reload: 5 }),
    }), env, upstream);
    expect(JSON.parse(upstream.mock.calls[0][1].body)).toEqual(status);
    expect((await proxyApi(request("/api/displays"), env, upstream)).status).toBe(404);
    expect((await proxyApi(request("/api/kd/performance"), env, upstream)).status).toBe(404);
  });
  it.each(["/api/kd/board/foh", "/api/table-plans"])("allows read-only access to %s", async (path) => {
    const upstream = vi.fn().mockResolvedValue(Response.json({}));
    expect((await proxyApi(request(path), env, upstream)).status).toBe(200);
    expect((await proxyApi(request(path, { method: "PUT" }), env, upstream)).status).toBe(404);
    expect(upstream).toHaveBeenCalledTimes(1);
  });
  it("pins pairing to the configured restaurant", async () => {
    const upstream = vi
      .fn()
      .mockResolvedValue(Response.json({ accessToken: "test" }));
    await proxyApi(
      request("/api/security/pair", {
        method: "POST",
        body: JSON.stringify({
          code: "12345678",
          expectedOrganizationId: "other",
        }),
      }),
      env,
      upstream,
    );
    expect(JSON.parse(upstream.mock.calls[0][1].body)).toEqual({
      code: "12345678",
      expectedOrganizationId: "restaurant",
    });
  });
  it("blocks other APIs and cross-origin requests", async () => {
    const upstream = vi.fn();
    expect((await proxyApi(request("/api/sync"), env, upstream)).status).toBe(
      404,
    );
    expect(
      (
        await proxyApi(
          request("/api/kd/board/diary", {
            headers: { Origin: "https://other.example" },
          }),
          env,
          upstream,
        )
      ).status,
    ).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  });
  it("does not follow API redirects with credentials", async () => {
    const upstream = vi.fn().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { Location: "https://other.example" },
      }),
    );
    expect(
      (await proxyApi(request("/api/kd/board/diary"), env, upstream)).status,
    ).toBe(502);
    expect(upstream.mock.calls[0][1].redirect).toBe("manual");
  });
});

it("allows the bookings-api board through the same authenticated proxy boundary", async () => {
  const upstream = vi
    .fn()
    .mockResolvedValue(Response.json({ source: "diary", boardRows: [] }));
  const response = await proxyApi(
    request("/api/kd/board/diary", {
      headers: { Authorization: "Bearer test" },
    }),
    env,
    upstream,
  );
  expect(response.status).toBe(200);
  expect(upstream.mock.calls[0][0].pathname).toBe("/api/kd/board/diary");
  expect(upstream.mock.calls[0][1].headers.get("authorization")).toBe(
    "Bearer test",
  );
});

it("rejects the retired ResOS endpoint", async () => {
  const upstream = vi.fn();
  expect((await proxyApi(request("/api/kd/board"), env, upstream)).status).toBe(
    404,
  );
  expect(upstream).not.toHaveBeenCalled();
});

it('only forwards the fixed new-order estimate and read-only reviews', async () => {
  const upstream = vi.fn(async () => Response.json({}));
  const path = '/api/kd/collection-recommendation';
  await proxyApi(request(path, {method:'POST', body:JSON.stringify({billId:'real-cheque'})}),env,upstream);
  const [[url,options]] = upstream.mock.calls;
  expect(url.pathname).toBe(path);
  expect(JSON.parse(options.body)).toEqual({billId:'foh-display-estimate',order:{starters:2,mains:2,other:0}});
  expect((await proxyApi(request('/api/kd/reviews'),env,upstream)).status).toBe(200);
  expect((await proxyApi(request('/api/kd/reviews',{method:'POST'}),env,upstream)).status).toBe(404);
});

it('forwards only scoped Pass commands and preserves conflicts without forwarding cookies', async () => {
  const path = '/api/kd/dispatch';
  const send = {
    action: 'send',
    target: 'takeaway',
    requestId: 'first',
    billId: '42',
    displayRef: '104',
    occurredAt: '2026-12-26T13:00:00Z',
    billItemIds: ['a'],
  };
  const upstream = vi.fn(async () =>
    Response.json({ ok: false, code: 'stale_bill' }, { status: 409 })
  );
  const post = (command) =>
    proxyApi(
      request(path, {
        method: 'POST',
        headers: { Authorization: 'Bearer test', Cookie: 'name=x' },
        body: JSON.stringify(command),
      }),
      env,
      upstream
    );
  const response = await post(send);
  expect(response.status).toBe(409);
  const [[url, options]] = upstream.mock.calls;
  expect(url.pathname).toBe(path);
  expect(options.headers.get('Authorization')).toBe('Bearer test');
  expect(options.headers.has('Cookie')).toBe(false);
  expect(JSON.parse(options.body)).toEqual(send);
  const repeat = { ...send, action: 'repeat', billItemIds: undefined, requestId: 'again' };
  expect((await post(repeat)).status).toBe(409);
  expect((await post({ ...repeat, action: 'undo', undoOf: 'first' })).status).toBe(409);
  for (const bad of [
    null,
    { ...send, organizationId: 'wrong' },
    { ...send, name: 'guest' },
    { ...send, billItemIds: [] },
    { ...send, action: 'repeat' },
    { ...repeat, target: 'all' },
    { ...repeat, action: 'undo' },
  ]) {
    expect((await post(bad)).status).toBe(400);
  }
  expect((await proxyApi(request(path), env, upstream)).status).toBe(404);
  expect(upstream).toHaveBeenCalledTimes(3);
});
