/**
 * Plugin-owned HTTP routes consumed by the browser half.
 * All routes are mounted on the authenticated DSH web server; mutations also
 * require a loopback Origin when the browser sends one.
 */
import { REGIONS, QoderUpstream } from "./upstream.js";

const ROUTE_PREFIX = "/plugins/dsh-qoder-pku";

function json(res, status, body) {
  const text = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(text);
}

function regionFrom(req, url) {
  const value = url.searchParams.get("region") ?? "cn";
  return value === "cn" || value === "global" ? value : undefined;
}

function regionFromBody(body) {
  return body?.region === "cn" || body?.region === "global" ? body.region : undefined;
}

function loopbackOrigin(req) {
  const origin = req.headers?.origin;
  if (origin === undefined || origin === "") return true;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === "http:" && (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost" || parsed.hostname === "[::1]");
  } catch {
    return false;
  }
}

async function readJsonBody(req, limit = 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) throw new Error("request body too large");
    chunks.push(chunk);
  }
  if (total === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function safeMessage(error, max = 300) {
  return String(error?.message ?? error ?? "unknown error").slice(0, max);
}

/**
 * @param {object} ctx context with webServer
 * @param {{upstreamOf:(region:string)=>object, getModels:(region:string)=>Promise<object>, getUsage:(region:string, options?:object)=>Promise<object>, credentialsOf:()=>object|undefined, namespace:string}} deps
 */
export function registerRoutes(ctx, deps) {
  const disposers = [];
  const mount = (path, methods, handler) => {
    const dispose = ctx.webServer.register({
      kind: "exact",
      path,
      handler: async (req, res) => {
        try {
          if (!methods.includes(req.method ?? "")) return json(res, 405, { ok: false, error: "method not allowed" });
          return await handler(req, res);
        } catch (error) {
          if (res.writableEnded) return;
          if (error?.code === "INVALID_BODY") return json(res, 400, { ok: false, error: "invalid JSON body" });
          return json(res, 500, { ok: false, error: safeMessage(error) });
        }
      },
    });
    if (typeof dispose === "function") disposers.push(dispose);
  };

  mount(`${ROUTE_PREFIX}/usage`, ["GET"], async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const region = regionFrom(req, url);
    if (!region) return json(res, 400, { ok: false, error: "unknown region" });
    const force = url.searchParams.get("refresh") === "1";
    try {
      const result = await deps.getUsage(region, { force });
      if (result.available === false) return json(res, 200, result);
      return json(res, 200, result);
    } catch (error) {
      const status = error?.kind === "missing-credential" ? 200 : 502;
      return json(res, status, {
        ok: false,
        available: false,
        region,
        reason: error?.kind ?? "usage-failed",
        error: safeMessage(error),
        ...(typeof error?.retryAfterMs === "number" ? { retryAfterMs: error.retryAfterMs } : {}),
      });
    }
  });

  mount(`${ROUTE_PREFIX}/models`, ["GET"], async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const region = regionFrom(req, url);
    if (!region) return json(res, 400, { ok: false, error: "unknown region" });
    const force = url.searchParams.get("refresh") === "1";
    try {
      const models = await deps.getModels(region, { force });
      return json(res, 200, { ok: true, region, models });
    } catch (error) {
      return json(res, 502, { ok: false, region, error: safeMessage(error) });
    }
  });

  mount(`${ROUTE_PREFIX}/status`, ["GET"], async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const region = regionFrom(req, url);
    if (!region) return json(res, 400, { ok: false, error: "unknown region" });
    const upstream = deps.upstreamOf(region);
    const credentials = deps.credentialsOf();
    let source = "none";
    let configured = false;
    let message;
    try {
      const resolved = await upstream.resolveCredential();
      source = resolved.source;
      configured = true;
    } catch (error) {
      message = safeMessage(error);
    }
    const envName = REGIONS[region].envPat;
    return json(res, 200, {
      ok: true,
      region,
      configured,
      source,
      envConfigured: Boolean((process.env[envName] ?? "").trim()),
      credentialsAvailable: Boolean(credentials),
      ...(message === undefined ? {} : { message }),
    });
  });

  mount(`${ROUTE_PREFIX}/pat`, ["POST"], async (req, res) => {
    if (!loopbackOrigin(req)) return json(res, 403, { ok: false, error: "forbidden origin" });
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return json(res, 400, { ok: false, error: "invalid JSON body" });
    }
    const region = regionFromBody(body);
    if (!region) return json(res, 400, { ok: false, error: "unknown region" });
    const credentials = deps.credentialsOf();
    if (!credentials) return json(res, 503, { ok: false, error: "credentials service is unavailable" });
    const key = `${deps.namespace}/${region}-pat`;
    const upstream = deps.upstreamOf(region);
    const wanted = typeof body.pat === "string" ? body.pat.trim() : "";
    try {
      if (body.action === "clear" || wanted === "") {
        await credentials.deleteRecord(key);
        upstream.holders.clear();
        return json(res, 200, { ok: true, region, configured: false, source: "none" });
      }
      if (wanted.length > 8192) return json(res, 400, { ok: false, error: "PAT is too long" });
      if (!wanted.startsWith("pt-") && !wanted.startsWith("dt-") && !wanted.startsWith("drt-")) {
        return json(res, 400, { ok: false, error: "PAT should start with pt-" });
      }
      try {
        await upstream.validatePat(wanted);
      } catch (error) {
        return json(res, 400, { ok: false, error: `PAT validation failed: ${safeMessage(error)}`, reason: error?.kind });
      }
      await credentials.modifyRecord(key, async () => ({ kind: "grant", payload: { pat: wanted } }));
      upstream.holders.clear();
      return json(res, 200, { ok: true, region, configured: true, source: "pat" });
    } catch (error) {
      return json(res, 500, { ok: false, error: safeMessage(error) });
    }
  });

  return disposers;
}

/** Usage results are coalesced and briefly cached to avoid duplicate upstream reads. */
export function createUsageReader(upstreamOf, cacheMs = 15000) {
  const cache = new Map();
  return async function getUsage(region, options = {}) {
    const now = Date.now();
    const cached = cache.get(region);
    if (!options.force && cached && (cached.pending || now - cached.at < cacheMs)) return cached.promise;
    const upstream = upstreamOf(region);
    const promise = (async () => {
      try {
        const result = await upstream.fetchUsage();
        return { ok: true, available: true, region, source: result.source, usage: result.usage, fetchedAt: Date.now() };
      } catch (error) {
        if (error?.kind === "missing-credential") {
          return { ok: false, available: false, region, reason: "no-credential", error: safeMessage(error) };
        }
        throw error;
      }
    })();
    const entry = { at: 0, pending: true, promise };
    cache.set(region, entry);
    try {
      const result = await promise;
      entry.pending = false;
      entry.at = Date.now();
      return result;
    } catch (error) {
      cache.delete(region);
      throw error;
    }
  };
}
