import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gfPaymentCutoffMs, grantFest } from '@/config/grantfest';
import { ADMIN_COOKIE, signAdminSession } from '@/lib/grantfest/adminAuth';
import { paymentAllowed } from '@/lib/grantfest/status';
import { getStore } from '@/lib/grantfest/store';
import { statusUrl } from '@/lib/grantfest/urls';
import { POST } from './route';

const PW = 'test-admin-password-123';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'gf-admin-test-'));
  vi.stubEnv('GRANTFEST_DATA_DIR', dir);
  vi.stubEnv('GRANTFEST_ADMIN_PASSWORD', PW);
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

type Opts = { cookie?: boolean; origin?: string; raw?: string };

function testReq(body: unknown, { cookie = true, origin = 'https://ucraft.uz', raw }: Opts = {}): Request {
  const headers: Record<string, string> = { host: 'ucraft.uz', origin, 'content-type': 'application/json' };
  if (cookie) headers.cookie = `${ADMIN_COOKIE}=${signAdminSession(PW)}`;
  return new Request('http://127.0.0.1:3000/api/grantfest/admin/test', {
    method: 'POST',
    headers,
    body: raw ?? JSON.stringify(body),
  });
}

const valid = (over: Record<string, unknown> = {}) => ({
  fullName: '  Aziza   Karimova ',
  telegram: '@Aziza_K',
  age: '17',
  amount: '2500',
  locale: 'uz',
  ...over,
});

type Reply = { ok: boolean; id?: string; statusUrl?: string; error?: string; fields?: Record<string, string> };

async function stored() {
  return (await getStore()).registrants();
}

describe('test tool: access', () => {
  it('answers 401 without a session and creates nothing', async () => {
    const res = await POST(testReq(valid(), { cookie: false }));
    expect(res.status).toBe(401);
    expect(await stored()).toHaveLength(0);
  });

  it('answers 403 to a cross-origin request, even with a session', async () => {
    const res = await POST(testReq(valid(), { origin: 'https://evil.example' }));
    expect(res.status).toBe(403);
    expect(await stored()).toHaveLength(0);
  });
});

describe('test tool: creating', () => {
  it('stores a TEST registration for the chosen amount and returns its status page', async () => {
    const res = await POST(testReq(valid()));
    expect(res.status).toBe(200);
    const body = (await res.json()) as Reply;
    expect(body.ok).toBe(true);
    expect(body.id).toMatch(/^[1-9]\d{6}$/);

    const [r] = await stored();
    expect(r).toMatchObject({
      id: body.id,
      fullName: 'Aziza Karimova',
      telegram: 'Aziza_K',
      age: 17,
      locale: 'uz',
      amount: 2500,
      test: true,
      status: 'unpaid',
      invites: [],
    });
    expect(body.statusUrl).toBe(statusUrl('uz', r.token));
  });

  it('defaults the language to English', async () => {
    const { locale, ...rest } = valid();
    void locale;
    expect((await POST(testReq(rest))).status).toBe(200);
    expect((await stored())[0].locale).toBe('en');
  });

  it('ignores the registration deadline: created and payable after the cutoff', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const after = gfPaymentCutoffMs + 60 * 60_000;
    vi.setSystemTime(after);

    expect((await POST(testReq(valid()))).status).toBe(200);
    const [r] = await stored();
    expect(r.test).toBe(true);
    expect(paymentAllowed(r, after)).toBe(true);
  });
});

describe('test tool: amount', () => {
  it.each([grantFest.minTestAmountUzs, grantFest.priceUzs, '1000', ' 49000 ', 12_345])('accepts %j', async (amount) => {
    const res = await POST(testReq(valid({ amount })));
    expect(res.status).toBe(200);
    expect((await stored())[0].amount).toBe(Number(String(amount).trim()));
  });

  it.each([
    [999, 'amount_range'],
    [49_001, 'amount_range'],
    [0, 'amount_range'],
    [-1000, 'amount_range'],
    ['999', 'amount_range'],
    [1500.5, 'amount_invalid'],
    ['1500.5', 'amount_invalid'],
    ['12abc', 'amount_invalid'],
    ['1e4', 'amount_invalid'],
    ['-1000', 'amount_invalid'],
    ['', 'amount_invalid'],
    [null, 'amount_invalid'],
    [true, 'amount_invalid'],
    ['9999999999', 'amount_invalid'],
    [Number.MAX_SAFE_INTEGER + 2, 'amount_invalid'],
  ])('refuses %j with %s and stores nothing', async (amount, code) => {
    const res = await POST(testReq(valid({ amount })));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, error: 'invalid', fields: { amount: code } });
    expect(await stored()).toHaveLength(0);
  });

  it('refuses a missing amount', async () => {
    const { amount, ...rest } = valid();
    void amount;
    const body = (await (await POST(testReq(rest))).json()) as Reply;
    expect(body.fields).toEqual({ amount: 'amount_invalid' });
  });
});

describe('test tool: validation', () => {
  it('reports every bad field at once, with the public form’s codes', async () => {
    const res = await POST(testReq({ fullName: 'Aziza', telegram: 'a b', age: '5', amount: 10, locale: 'de' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      ok: false,
      error: 'invalid',
      fields: {
        fullName: 'name_full',
        telegram: 'telegram_invalid',
        age: 'age_range',
        amount: 'amount_range',
        locale: 'locale_invalid',
      },
    });
    expect(await stored()).toHaveLength(0);
  });

  it('treats an empty or non-object body as all fields missing', async () => {
    for (const body of [{}, [], 'text', null]) {
      const reply = (await (await POST(testReq(body))).json()) as Reply;
      expect(reply.fields).toEqual({
        fullName: 'name_required',
        telegram: 'telegram_required',
        age: 'age_required',
        amount: 'amount_invalid',
      });
    }
    expect(await stored()).toHaveLength(0);
  });

  it('refuses a locale that only looks like one', async () => {
    for (const locale of ['EN', 'toString', '__proto__', 1]) {
      const reply = (await (await POST(testReq(valid({ locale })))).json()) as Reply;
      expect(reply.fields).toEqual({ locale: 'locale_invalid' });
    }
  });

  it('answers 400 to a body that is not JSON and 413 to one that is too large', async () => {
    expect((await POST(testReq(null, { raw: '{"fullName":' }))).status).toBe(400);
    expect((await POST(testReq(valid({ fullName: `Aziza ${'K'.repeat(3000)}` })))).status).toBe(413);
    expect(await stored()).toHaveLength(0);
  });
});
