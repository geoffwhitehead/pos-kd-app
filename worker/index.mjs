import { validDispatch } from "./dispatch.mjs";
import { observeHttp, operationFor, writeObservation } from "./observability.mjs";
const routes = new Set([
  "GET /api/kd/board/diary",
  "GET /api/kd/board/foh",
  "GET /api/table-plans",
  "GET /api/kd/reviews",
  "POST /api/kd/screen",
  "POST /api/kd/dispatch",
  "POST /api/kd/collection-recommendation",
  "POST /api/security/pair",
  "PUT /api/auth/refresh-tokens",
]);

function failure(status, message) {
  return Response.json(
    { success: false, message },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    },
  );
}

export async function proxyApi(request, env, upstreamFetch = fetch, requestId = crypto.randomUUID()) {
  const url = new URL(request.url);
  if (!routes.has(`${request.method} ${url.pathname}`))
    return failure(404, "Not found.");
  if (
    request.headers.get("X-Kitchen-Request") !== "1" ||
    (request.headers.has("Origin") &&
      request.headers.get("Origin") !== url.origin) ||
    (request.headers.has("Sec-Fetch-Site") &&
      request.headers.get("Sec-Fetch-Site") !== "same-origin")
  )
    return failure(403, "Request not permitted.");

  const logFailure = (stage, errorCategory, upstreamStatus) => writeObservation({
    service: 'pos-kitchen', event: 'dependency_failure', layer: 'worker', operation: operationFor(request),
    dependency: 'pos-server', requestId, stage, errorCategory, upstreamStatus,
  });
  const target = URL.parse(env.POS_API_ORIGIN);
  if (
    !target || target.protocol !== "https:" ||
    target.username ||
    target.password ||
    target.pathname !== "/" ||
    target.search ||
    target.hash
  ) {
    logFailure('configuration', 'unexpected');
    throw new Error("Invalid API origin");
  }
  target.pathname = url.pathname;
  const headers = new Headers({ Accept: "application/json", "X-Nomii-Request-Id": requestId });
  for (const name of [
    "Authorization",
    "X-Refresh-Token",
    "X-Refresh-Request-Id",
    "Content-Type",
  ]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  let body;
  if (url.pathname === "/api/security/pair") {
    let payload;
    try {
      payload = await request.json();
    } catch {
      return failure(400, "Invalid pairing request.");
    }
    if (typeof payload?.code !== "string" || payload.code.length > 32)
      return failure(400, "Invalid pairing code.");
    body = JSON.stringify({
      code: payload.code,
      expectedOrganizationId: env.ORGANIZATION_ID,
    });
    headers.set("Content-Type", "application/json");
  }
  if (url.pathname === "/api/kd/collection-recommendation") {
    // A display can only estimate a new order. It cannot change existing demand.
    body = JSON.stringify({
      billId: "foh-display-estimate",
      order: { starters: 2, mains: 2, other: 0 },
    });
    headers.set("Content-Type", "application/json");
  }
  if (url.pathname === "/api/kd/dispatch") {
    const command = await request.json().catch(() => null);
    if (!validDispatch(command)) {
      return failure(400, "Invalid dispatch.");
    }
    body = JSON.stringify(command);
    headers.set("Content-Type", "application/json");
  }
  if (url.pathname === "/api/kd/screen") {
    try {
      const {slot, view, version, lastUpdate} = await request.json();
      body = JSON.stringify({slot, view, version, lastUpdate});
      headers.set("Content-Type","application/json");
    } catch {
      return failure(400,"Invalid screen status.");
    }
  }
  let upstream;
  try {
    upstream = await upstreamFetch(target, {
      method: request.method,
      headers,
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    const timeout = ['TimeoutError', 'AbortError'].includes(error?.name);
    logFailure('fetch', timeout ? 'dependency_timeout' : 'dependency_unavailable');
    throw error;
  }
  if ((upstream.status >= 300 && upstream.status < 400) || upstream.status >= 500) {
    logFailure('upstream_status', 'dependency_unavailable', upstream.status);
  }
  if (upstream.status >= 300 && upstream.status < 400)
    return failure(502, "Unexpected API redirect.");
  const responseHeaders = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  for (const name of ["Authorization", "X-Refresh-Token", "Retry-After"]) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export default {
  async fetch(request, env) {
    const pathname = new URL(request.url).pathname;
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      const requestId = crypto.randomUUID();
      return observeHttp("pos-kitchen", "production", request, async () => {
        try {
          return await proxyApi(request, env, fetch, requestId);
        } catch {
          return failure(502, "Kitchen data unavailable. Retrying shortly.");
        }
      }, requestId);
    }
    return env.ASSETS.fetch(request);
  },
};
