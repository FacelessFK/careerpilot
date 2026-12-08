import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { APP_VERSION, CareerPilotError } from '@careerpilot/core';
import { extractJobPage, type ExtractedJobPage } from './html.js';

/**
 * Fetches one job page for manual intake, only when the user runs `careerpilot jobs add --url`.
 * This is not a crawler: one page, no links followed, no login, no cookies, no JavaScript.
 * Not available to AI hosts (there is no MCP fetch tool).
 */
export interface FetchJobOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  /** Tests only: allow loopback and private addresses. */
  allowPrivateHosts?: boolean;
  fetchImpl?: typeof fetch;
}

export interface FetchedJobPage extends ExtractedJobPage {
  /** The URL after redirects. */
  url: string;
  retrievedAt: string;
  contentType: string;
}

export const JOB_FETCH_MAX_BYTES = 2 * 1024 * 1024;
export const USER_AGENT = `CareerPilot/${APP_VERSION} (manual job intake; one page on user request)`;

/** True for loopback, private, link-local, CGNAT, multicast and unspecified addresses. */
export function isPrivateAddress(address: string): boolean {
  const v = isIP(address);
  if (v === 4) {
    const [a = 0, b = 0] = address.split('.').map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (v === 6) {
    const x = address.toLowerCase();
    if (x === '::' || x === '::1') return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(x);
    if (mapped?.[1]) return isPrivateAddress(mapped[1]);
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(x);
  }
  return true;
}

/** Validates a URL typed by the user. Returns the parsed URL. */
export function checkJobUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new CareerPilotError('VALIDATION', `Not a valid URL: ${raw}`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new CareerPilotError('VALIDATION', 'Only http and https job URLs are supported.');
  }
  if (url.username || url.password) {
    throw new CareerPilotError('VALIDATION', 'URLs with a user name or password are not accepted.');
  }
  url.hash = '';
  return url;
}

async function assertPublicHost(url: URL, allowPrivate: boolean): Promise<void> {
  if (allowPrivate) return;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    throw new CareerPilotError('UNSAFE_PATH', `Refusing to fetch ${host}: not a public address.`);
  }
  const addresses = isIP(host)
    ? [{ address: host }]
    : await lookup(host, { all: true, order: 'verbatim' }).catch(() => {
        throw new CareerPilotError(
          'ENVIRONMENT',
          `Could not resolve ${host}. Check the URL and your connection.`,
        );
      });
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) {
    throw new CareerPilotError(
      'UNSAFE_PATH',
      `Refusing to fetch ${host}: it resolves to a private or local address.`,
    );
  }
}

function charsetOf(contentType: string, head: Uint8Array): string {
  const fromHeader = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1];
  if (fromHeader) return fromHeader;
  const sniff = new TextDecoder('latin1').decode(head.subarray(0, 2048));
  return /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(sniff)?.[1] ?? 'utf-8';
}

async function readCapped(res: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get('content-length') ?? '0');
  if (declared > maxBytes) {
    throw new CareerPilotError(
      'VALIDATION',
      `The page is larger than ${Math.round(maxBytes / 1024)} KB.`,
    );
  }
  if (!res.body) return new Uint8Array();
  const reader = (res.body as ReadableStream<Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new CareerPilotError(
        'VALIDATION',
        `The page is larger than ${Math.round(maxBytes / 1024)} KB.`,
      );
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

export async function fetchJobPage(
  raw: string,
  options: FetchJobOptions = {},
): Promise<FetchedJobPage> {
  const maxBytes = options.maxBytes ?? JOB_FETCH_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? 5;
  const doFetch = options.fetchImpl ?? fetch;
  const signal = AbortSignal.timeout(options.timeoutMs ?? 20_000);
  let url = checkJobUrl(raw);
  for (let hop = 0; ; hop++) {
    await assertPublicHost(url, options.allowPrivateHosts === true);
    let res: Response;
    try {
      res = await doFetch(url, {
        redirect: 'manual',
        signal,
        headers: {
          'user-agent': USER_AGENT,
          accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
        },
        credentials: 'omit',
      });
    } catch (error) {
      if (error instanceof CareerPilotError) throw error;
      const timedOut =
        error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      throw new CareerPilotError(
        'ENVIRONMENT',
        timedOut
          ? 'The page took too long to load.'
          : `Could not fetch the page: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      await res.body?.cancel();
      if (!location)
        throw new CareerPilotError(
          'ENVIRONMENT',
          `Redirect without a location (HTTP ${res.status}).`,
        );
      if (hop >= maxRedirects) throw new CareerPilotError('ENVIRONMENT', 'Too many redirects.');
      url = checkJobUrl(new URL(location, url).toString());
      continue;
    }
    if (res.status === 401 || res.status === 403) {
      await res.body?.cancel();
      throw new CareerPilotError(
        'ENVIRONMENT',
        `The site refused the request (HTTP ${res.status}). CareerPilot does not log in or work around access controls; copy the job text from your browser and use --text or --file instead.`,
      );
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new CareerPilotError('ENVIRONMENT', `The site answered HTTP ${res.status}.`);
    }
    const contentType = res.headers.get('content-type') ?? '';
    if (!/^(text\/html|application\/xhtml\+xml|text\/plain)/i.test(contentType)) {
      await res.body?.cancel();
      throw new CareerPilotError(
        'VALIDATION',
        `Unsupported page type "${contentType || 'unknown'}". Save the job as a file and use --file instead.`,
      );
    }
    const bytes = await readCapped(res, maxBytes);
    let html: string;
    try {
      html = new TextDecoder(charsetOf(contentType, bytes)).decode(bytes);
    } catch {
      html = new TextDecoder('utf-8').decode(bytes);
    }
    const page = /^text\/plain/i.test(contentType)
      ? { text: html, title: null, company: null, structured: false }
      : extractJobPage(html);
    return { ...page, url: url.toString(), retrievedAt: new Date().toISOString(), contentType };
  }
}
