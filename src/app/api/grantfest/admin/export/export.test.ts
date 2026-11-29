import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ADMIN_COOKIE, signAdminSession } from '@/lib/grantfest/adminAuth';
import { EXPORT_COLUMNS } from '@/lib/grantfest/csv';
import { getStore } from '@/lib/grantfest/store';
import type { Registrant } from '@/lib/grantfest/types';
import { GET } from './route';

const PW = 'test-admin-password-123';
const KEY = 'test-export-key-0123456789abcdef';
const TOKEN = 'TokPaid1234567abcdefgh';
const LINK = 'https://t.me/+PaidPersonLink01';
/** 00:30 on 18 October in Tashkent, still the 17th in UTC: the filename must say the 18th. */
const NOW = new Date('2026-10-17T19:30:00.000Z');

let dir: string;

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'gf-admin-export-'));
  vi.stubEnv('GRANTFEST_DATA_DIR', dir);
  vi.stubEnv('GRANTFEST_ADMIN_PASSWORD', PW);
  vi.stubEnv('GRANTFEST_EXPORT_KEY', KEY);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);

  const reg = (over: Partial<Registrant> & Pick<Registrant, 'id' | 'token'>): Registrant => ({
    fullName: 'Test Person',
    telegram: `user${over.id}`,
    age: 19,
    locale: 'en',
    createdAt: '2026-10-10T06:00:00.000Z',
    updatedAt: '2026-10-10T06:00:00.000Z',
    amount: 49_000,
    status: 'unpaid',
    invites: [],
    ...over,
  });
  const store = await getStore();
  await store.write((w) => {
    w.putRegistrant(
      reg({
        id: '1234567',
        token: TOKEN,
        fullName: 'Aziza Karimova',
        status: 'paid',
        paidAt: '2026-10-10T06:05:00.000Z',
        paidTxn: '4455667788',
        tgUserId: 777_000_111,
        invites: [{ link: LINK, name: 'GF #1234567', createdAt: '2026-10-10T06:05:01.000Z', expiresAt: '2026-10-13T06:05:01.000Z' }],
      }),
    );
    w.putRegistrant(
      reg({ id: '2345678', token: 'TokHostile234567abcdef', fullName: '=HYPERLINK("https://evil.example","x")', createdAt: '2026-10-11T06:00:00.000Z' }),
    );
    w.putRegistrant(reg({ id: '3456789', token: 'TokTest3456789abcdefgh', amount: 1_000, test: true, createdAt: '2026-10-12T06:00:00.000Z' }));
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows may still hold the file open; the OS cleans its temp dir.
  }
});

function exportReq({ key, cookie }: { key?: string; cookie?: boolean } = {}): Request {
  const headers: Record<string, string> = { host: 'ucraft.uz' };
  if (cookie) headers.cookie = `${ADMIN_COOKIE}=${signAdminSession(PW)}`;
  const qs = key === undefined ? '' : `?key=${encodeURIComponent(key)}`;
  return new Request(`http://127.0.0.1:3000/api/grantfest/admin/export${qs}`, { headers });
}

async function bytesOf(res: Response): Promise<Uint8Array> {
  return new Uint8Array(await res.arrayBuffer());
}

/** Keeps a leading BOM in the text, unlike `Response.text()`. */
const decode = (bytes: Uint8Array) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);

const BOM = [0xef, 0xbb, 0xbf];

describe('export: who may read it', () => {
  it('answers 401 with no session and no key, and gives away no data', async () => {
    const res = await GET(exportReq());
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ ok: false, error: 'unauthorized' });
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it.each([
    ['a wrong key', 'test-export-key-0123456789abcdeX'],
    ['a key with a character missing', KEY.slice(0, -1)],
    ['an empty key', ''],
  ])('answers 401 to %s', async (_label, key) => {
    const res = await GET(exportReq({ key }));
    expect(res.status).toBe(401);
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
  });

  it('lets a present key decide alone: a wrong one is 401 even in a logged-in browser', async () => {
    expect((await GET(exportReq({ key: 'wrong-key-wrong-key-wrong-key', cookie: true }))).status).toBe(401);
  });

  it('accepts no key at all while GRANTFEST_EXPORT_KEY is unset', async () => {
    vi.stubEnv('GRANTFEST_EXPORT_KEY', '');
    expect((await GET(exportReq({ key: KEY }))).status).toBe(401);
    expect((await GET(exportReq({ key: '' }))).status).toBe(401);
  });
});

describe('export: the admin download (session cookie)', () => {
  it('is an attachment named for the Tashkent date, with a UTF-8 BOM', async () => {
    const res = await GET(exportReq({ cookie: true }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="grantfest-registrations-2026-10-18.csv"');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');

    const bytes = await bytesOf(res);
    expect([...bytes.slice(0, 3)]).toEqual(BOM);
    expect(decode(bytes.slice(3)).split('\r\n')[0]).toBe(EXPORT_COLUMNS.join(','));
  });
});

describe('export: Google Sheets (?key=)', () => {
  it('is inline and has no BOM, which Sheets would keep as a stray character', async () => {
    const res = await GET(exportReq({ key: KEY }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe('inline');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');

    const bytes = await bytesOf(res);
    expect([...bytes.slice(0, 3)]).not.toEqual(BOM);
    expect(decode(bytes).startsWith('id,full_name,')).toBe(true);
  });

  it('holds the same rows as the download', async () => {
    const viaKey = decode(await bytesOf(await GET(exportReq({ key: KEY }))));
    const viaCookie = decode((await bytesOf(await GET(exportReq({ cookie: true })))).slice(3));
    expect(viaKey).toBe(viaCookie);
  });
});

describe('export: contents', () => {
  it('lists every registration, test ones included, oldest first', async () => {
    const lines = decode(await bytesOf(await GET(exportReq({ key: KEY })))).split('\r\n');
    expect(lines).toHaveLength(5);
    expect(lines.slice(1, 4).map((l) => l.slice(0, 7))).toEqual(['1234567', '2345678', '3456789']);
    expect(lines[1]).toBe(
      '1234567,Aziza Karimova,user1234567,19,paid,49000,2026-10-10 11:05,4455667788,2026-10-10 11:00,en,yes,,no,no',
    );
    expect(lines[3].endsWith(',yes,no')).toBe(true);
    expect(lines[4]).toBe('');
  });

  it('carries no token, no invite link, no status page link and no secret', async () => {
    for (const opts of [{ key: KEY }, { cookie: true }]) {
      const text = decode(await bytesOf(await GET(exportReq(opts))));
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain('Tok');
      expect(text).not.toContain(LINK);
      expect(text).not.toContain('t.me');
      expect(text).not.toContain('/grantfest/status/');
      expect(text).not.toContain(KEY);
      expect(text).not.toContain(PW);
    }
  });

  it('turns a name that starts like a formula into text', async () => {
    const text = decode(await bytesOf(await GET(exportReq({ key: KEY }))));
    expect(text).toContain(`2345678,"'=HYPERLINK(""https://evil.example"",""x"")",`);
    expect(text).not.toMatch(/(^|,)=HYPERLINK/m);
  });
});
