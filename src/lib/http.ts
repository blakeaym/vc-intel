/**
 * Outbound HTTP for ingestion. Only https, only allow-listed hosts, bounded size and time,
 * per-host pacing, retries with backoff on 429/5xx. Never follows redirects to other hosts.
 */
const ALLOWED_HOSTS = new Set([
  "export.arxiv.org",
  "api.openalex.org",
  "api.github.com",
  "eutils.ncbi.nlm.nih.gov",
  "api.pushover.net",
  "api.anthropic.com",
]);

export class UnsafeUrlError extends Error {}

export function assertSafeUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new UnsafeUrlError(`invalid URL`);
  }
  if (u.protocol !== "https:") throw new UnsafeUrlError(`only https is allowed: ${u.protocol}`);
  if (u.username || u.password) throw new UnsafeUrlError("credentials in URL are not allowed");
  if (u.port && u.port !== "443") throw new UnsafeUrlError("non-standard port");
  if (!ALLOWED_HOSTS.has(u.hostname)) throw new UnsafeUrlError(`host not allow-listed: ${u.hostname}`);
  return u;
}

const lastCall = new Map<string, number>();

async function pace(host: string, minIntervalMs: number) {
  const now = Date.now();
  const wait = (lastCall.get(host) ?? 0) + minIntervalMs - now;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall.set(host, Date.now());
}

export type FetchOpts = {
  minIntervalMs: number;
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxBytes?: number;
  retries?: number;
  method?: "GET" | "POST";
  body?: string;
  fetchImpl?: typeof fetch;
};

export async function safeFetchText(raw: string, opts: FetchOpts): Promise<{ status: number; text: string }> {
  const url = assertSafeUrl(raw);
  const f = opts.fetchImpl ?? fetch;
  const retries = opts.retries ?? 3;
  const maxBytes = opts.maxBytes ?? 10_000_000;
  let attempt = 0;
  for (;;) {
    await pace(url.hostname, opts.minIntervalMs);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 30_000);
    try {
      const res = await f(url, {
        method: opts.method ?? "GET",
        body: opts.body,
        headers: { "user-agent": "vc-intel/0.1 (private research tool)", ...opts.headers },
        redirect: "manual",
        signal: ctrl.signal,
      });
      if (res.status >= 300 && res.status < 400) throw new UnsafeUrlError(`redirect refused (${res.status})`);
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        const ra = Number(res.headers.get("retry-after"));
        const backoff = Number.isFinite(ra) && ra > 0 ? ra * 1000 : 1000 * 2 ** attempt;
        attempt++;
        await new Promise((r) => setTimeout(r, Math.min(backoff, 60_000)));
        continue;
      }
      const text = await res.text();
      if (text.length > maxBytes) throw new Error(`response too large (${text.length} bytes)`);
      return { status: res.status, text };
    } catch (e) {
      if (e instanceof UnsafeUrlError || attempt >= retries) throw e;
      attempt++;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    } finally {
      clearTimeout(timer);
    }
  }
}
