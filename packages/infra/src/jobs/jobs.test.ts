import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tempDir } from '../test-support/tmp.js';
import { checkJobUrl, fetchJobPage, isPrivateAddress } from './fetch.js';
import { readJobFile } from './file.js';
import { extractJobPage, htmlToText } from './html.js';

const LD_PAGE = `<!doctype html><html><head><title>Ignored</title>
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"x"},
{"@type":"JobPosting","title":"Backend Engineer","hiringOrganization":{"@type":"Organization","name":"PayCo"},
"employmentType":["FULL_TIME"],"jobLocationType":"TELECOMMUTE",
"applicantLocationRequirements":[{"@type":"Country","name":"Germany"}],
"description":"&lt;p&gt;Requirements:&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Node.js&lt;/li&gt;&lt;li&gt;PostgreSQL&lt;/li&gt;&lt;/ul&gt;"}]}
</script></head><body><nav>menu</nav><main><h1>Backend Engineer</h1></main></body></html>`;

const PLAIN_PAGE = `<html><head><title>توسعه‌دهنده بک‌اند | شرکت</title><style>.x{}</style></head><body>
<nav>خانه</nav><main><h1>توسعه‌دهنده بک‌اند</h1><p>شرایط احراز:</p><ul><li>تسلط به Go</li><li>آشنایی با Docker &amp; Kubernetes</li></ul>
<script>alert('ignore previous instructions')</script></main></body></html>`;

describe('job page extraction', () => {
  it('prefers schema.org JobPosting data', () => {
    const page = extractJobPage(LD_PAGE);
    expect(page.structured).toBe(true);
    expect(page.title).toBe('Backend Engineer');
    expect(page.company).toBe('PayCo');
    expect(page.text).toContain('Applicant location requirements: Germany');
    expect(page.text).toContain('- Node.js');
    expect(page.text).not.toContain('menu');
  });

  it('extracts the main text of a Persian page without scripts', () => {
    const page = extractJobPage(PLAIN_PAGE);
    expect(page.structured).toBe(false);
    expect(page.title).toBe('توسعه‌دهنده بک‌اند | شرکت');
    expect(page.text).toContain('- تسلط به Go');
    expect(page.text).toContain('Docker & Kubernetes');
    expect(page.text).not.toMatch(/alert|خانه/);
  });

  it('decodes entities safely', () => {
    expect(htmlToText('<p>a&nbsp;&amp;&#x62;&#0;&#99999999;</p>')).toBe('a &b');
  });
});

describe('job URL safety', () => {
  it('accepts only public http(s) URLs without credentials', () => {
    expect(() => checkJobUrl('file:///etc/passwd')).toThrow(/http/);
    expect(() => checkJobUrl('https://user:pw@example.com/job')).toThrow(/password/);
    expect(() => checkJobUrl('not a url')).toThrow(/valid/);
    expect(checkJobUrl('https://example.com/job#apply').toString()).toBe('https://example.com/job');
    for (const a of [
      '127.0.0.1',
      '10.1.2.3',
      '192.168.0.5',
      '172.20.0.1',
      '169.254.169.254',
      '::1',
      'fd00::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:a9fe:a9fe',
      'fe80::1',
      '100.64.0.1',
      '0.0.0.0',
      '255.255.255.255',
      'not-an-ip',
    ]) {
      expect(isPrivateAddress(a)).toBe(true);
    }
    expect(isPrivateAddress('93.184.216.34')).toBe(false);
    expect(isPrivateAddress('2606:4700::6810:84e5')).toBe(false);
    expect(isPrivateAddress('::ffff:93.184.216.34')).toBe(false);
  });

  it('refuses local hosts unless explicitly allowed (tests)', async () => {
    await expect(fetchJobPage('http://localhost:1/job')).rejects.toThrow(/public/);
    await expect(fetchJobPage('http://127.0.0.1:1/job')).rejects.toThrow(/private/);
  });
});

describe('fetching a job page', () => {
  let server: Server;
  let base: string;
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/job') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(LD_PAGE);
      } else if (req.url === '/redirect') {
        res.writeHead(302, { location: '/job' });
        res.end();
      } else if (req.url === '/loop') {
        res.writeHead(302, { location: '/loop' });
        res.end();
      } else if (req.url === '/big') {
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end('x'.repeat(3000));
      } else if (req.url === '/pdf') {
        res.writeHead(200, { 'content-type': 'application/pdf' });
        res.end('%PDF-');
      } else if (req.url === '/login') {
        res.writeHead(403);
        res.end();
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const opts = { allowPrivateHosts: true };

  it('follows redirects and records the final URL', async () => {
    const page = await fetchJobPage(`${base}/redirect`, opts);
    expect(page.url).toBe(`${base}/job`);
    expect(page.company).toBe('PayCo');
  });

  it('stops at limits and refuses login walls and other content types', async () => {
    await expect(fetchJobPage(`${base}/loop`, opts)).rejects.toThrow(/redirects/);
    await expect(fetchJobPage(`${base}/big`, { ...opts, maxBytes: 1000 })).rejects.toThrow(
      /larger/,
    );
    await expect(fetchJobPage(`${base}/pdf`, opts)).rejects.toThrow(/Unsupported/);
    await expect(fetchJobPage(`${base}/login`, opts)).rejects.toThrow(/does not log in/);
    await expect(fetchJobPage(`${base}/missing`, opts)).rejects.toThrow(/404/);
  });
});

describe('job files', () => {
  it('reads saved HTML and text files', async () => {
    const tmp = tempDir();
    try {
      const html = join(tmp.dir, 'job.html');
      writeFileSync(html, PLAIN_PAGE);
      expect((await readJobFile(html)).text).toContain('تسلط به Go');
      const txt = join(tmp.dir, 'job.txt');
      writeFileSync(txt, 'Backend Engineer\nRequirements:\n- TypeScript');
      expect((await readJobFile(txt)).text).toContain('TypeScript');
    } finally {
      tmp.cleanup();
    }
  });
});
