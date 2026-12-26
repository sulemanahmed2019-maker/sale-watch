// Polite HTTP: one request at a time per site, a pause between requests,
// and it waits when a site answers "too many requests".

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class HttpError extends Error {
  constructor(status, url) {
    super(`HTTP ${status} from ${new URL(url).host}`);
    this.status = status;
  }
}

export function makeHttp({ userAgent, delayMs = 2500, maxRetryWaitSec = 120, log = () => {} }) {
  const lastHit = new Map();

  async function get(url, { accept = 'application/json', retries = 2 } = {}) {
    const host = new URL(url).host;
    for (let attempt = 0; ; attempt++) {
      const wait = (lastHit.get(host) ?? 0) + delayMs - Date.now();
      if (wait > 0) await sleep(wait);
      let res;
      try {
        res = await fetch(url, {
          headers: { 'User-Agent': userAgent, Accept: accept },
          redirect: 'follow',
          signal: AbortSignal.timeout(30_000),
        });
      } finally {
        lastHit.set(host, Date.now());
      }
      if (res.status === 429 || res.status === 503) {
        await res.arrayBuffer().catch(() => {});
        if (attempt >= retries) throw new HttpError(res.status, url);
        const retryAfter = Number(res.headers.get('retry-after')) || 30;
        const sec = Math.min(retryAfter, maxRetryWaitSec) + 2;
        log(`  ${host} asked us to slow down, waiting ${sec}s`);
        await sleep(sec * 1000);
        continue;
      }
      return res;
    }
  }

  return { get };
}
