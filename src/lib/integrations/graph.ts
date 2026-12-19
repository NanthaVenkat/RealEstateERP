import "server-only";

/**
 * Minimal Meta Graph API client: server-side only, with a timeout, retries for rate limits and transient errors, and
 * pagination. META_GRAPH_BASE_URL may point at a test double; production uses graph.facebook.com.
 */
export const DEFAULT_GRAPH_VERSION = "v23.0";
const TRANSIENT_CODES = new Set([1, 2, 4, 17, 32, 341, 613, 80000, 80003, 80004]);

export class GraphError extends Error {
  constructor(message: string, public status: number, public code?: number, public subcode?: number, public traceId?: string) {
    super(message);
  }
  /** Token expired or permissions revoked: a person has to fix the credentials. */
  get isAuth() { return this.code === 190 || this.code === 102 || this.code === 10 || (this.code !== undefined && this.code >= 200 && this.code < 300); }
}

type Opts = { token: string; version?: string; method?: "GET" | "POST"; params?: Record<string, string | number | undefined>; retries?: number };

const base = () => (process.env.META_GRAPH_BASE_URL || "https://graph.facebook.com").replace(/\/$/, "");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function buildUrl(path: string, version: string, params: Opts["params"]) {
  const u = new URL(`${base()}/${version}/${path.replace(/^\//, "")}`);
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined) u.searchParams.set(k, String(v));
  return u;
}

async function request<T>(url: URL, opts: Opts): Promise<T> {
  const attempts = (opts.retries ?? 2) + 1;
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    if (i > 0) await sleep(Math.min(8000, 1000 * 2 ** (i - 1)));
    try {
      const res = await fetch(url, {
        method: opts.method ?? "GET",
        headers: { Authorization: `Bearer ${opts.token}`, Accept: "application/json" },
        signal: AbortSignal.timeout(25_000),
        cache: "no-store",
      });
      const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number; error_subcode?: number; fbtrace_id?: string; error_user_msg?: string } } & T;
      if (res.ok && !body.error) return body;
      const e = body.error ?? {};
      const err = new GraphError(e.error_user_msg || e.message || `Meta API returned HTTP ${res.status}.`, res.status, e.code, e.error_subcode, e.fbtrace_id);
      if (res.status >= 500 || (e.code !== undefined && TRANSIENT_CODES.has(e.code))) { last = err; continue; }
      throw err;
    } catch (e) {
      if (e instanceof GraphError) throw e;
      last = new GraphError(e instanceof Error && e.name === "TimeoutError" ? "Meta API did not respond in time." : `Could not reach the Meta API (${e instanceof Error ? e.message : "network error"}).`, 0);
    }
  }
  throw last;
}

export function graphGet<T>(path: string, opts: Opts): Promise<T> {
  return request<T>(buildUrl(path, opts.version ?? DEFAULT_GRAPH_VERSION, opts.params), opts);
}

/** Follow `paging.next` and return every row (capped, so a misconfigured request can't run forever). */
export async function graphGetAll<T>(path: string, opts: Opts, maxRows = 20_000): Promise<T[]> {
  const rows: T[] = [];
  let url: URL | null = buildUrl(path, opts.version ?? DEFAULT_GRAPH_VERSION, { limit: 500, ...opts.params });
  while (url && rows.length < maxRows) {
    const page: { data?: T[]; paging?: { next?: string } } = await request(url, opts);
    rows.push(...(page.data ?? []));
    const next = page.paging?.next;
    // Only follow pagination links back to the same Graph host.
    url = next && new URL(next).origin === new URL(base()).origin ? new URL(next) : null;
  }
  return rows;
}
