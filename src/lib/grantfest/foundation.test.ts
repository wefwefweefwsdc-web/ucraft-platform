import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  click,
  gfDeadlineMs,
  gfOpensAtMs,
  gfPaymentCutoffMs,
  grantFest,
  lessonCount,
  paymentWindowOpen,
  program,
  registrationPhase,
} from '@/config/grantfest';
import { handleKey, normalizeTelegramHandle, sameHandle } from './handle';
import { isAccessToken, isRegistrantId, mintAccessToken, mintRegistrantId } from './ids';
import { clickPayUrl } from './payUrl';
import { absoluteUrl, botStartUrl, siteUrl, statusUrl } from './urls';
import { adminPassword, botConfig, clickSecret, dataDir, exportKey, parseIdList } from './env';
import {
  PENDING_WINDOW_MS,
  currentInvite,
  displayStatus,
  inviteUsable,
  latestTxn,
  paymentAllowed,
  paymentOffered,
} from './status';
import { passwordMatches, signAdminSession, verifyAdminSession, ADMIN_SESSION_MS } from './adminAuth';
import type { ClickTxn, Invite, Registrant } from './types';

describe('dates and phases', () => {
  it('resolves the brief\'s dates in Tashkent time', () => {
    // Opens at midnight 10 October Tashkent = 19:00 UTC on the 9th.
    expect(gfOpensAtMs).toBe(Date.parse('2026-10-09T19:00:00Z'));
    // Closes at the end of 17 October Tashkent.
    expect(gfDeadlineMs).toBe(Date.parse('2026-10-17T18:59:59Z'));
    expect(gfPaymentCutoffMs - gfDeadlineMs).toBe(grantFest.paymentGraceMinutes * 60_000);
  });

  it('answers before / open / closed at the exact boundaries', () => {
    expect(registrationPhase(gfOpensAtMs - 1)).toBe('before');
    expect(registrationPhase(gfOpensAtMs)).toBe('open');
    expect(registrationPhase(gfDeadlineMs)).toBe('open');
    expect(registrationPhase(gfDeadlineMs + 1)).toBe('closed');
  });

  it('keeps the payment window open through the grace period only', () => {
    expect(paymentWindowOpen(gfDeadlineMs + 1)).toBe(true);
    expect(paymentWindowOpen(gfPaymentCutoffMs)).toBe(true);
    expect(paymentWindowOpen(gfPaymentCutoffMs + 1)).toBe(false);
  });

  it('has six lessons in three modules, in the brief\'s order', () => {
    expect(lessonCount).toBe(6);
    expect(program.map((m) => m.lessons.map((l) => l.number))).toEqual([[1, 2, 3], [4, 5], [6]]);
    expect(program[1].lessons[0].speakers).toEqual(['tba-guest']);
    expect(program[2].lessons[0].speakers).toEqual(['abdulaziz', 'tbc-us']);
  });

  it('charges 49,000 UZS', () => {
    expect(grantFest.priceUzs).toBe(49_000);
  });
});

describe('normalizeTelegramHandle', () => {
  it.each([
    ['@ucraft911', 'ucraft911'],
    ['ucraft911', 'ucraft911'],
    ['  @UCraft911  ', 'UCraft911'],
    ['t.me/ucraft911', 'ucraft911'],
    ['https://t.me/ucraft911', 'ucraft911'],
    ['http://www.t.me/ucraft911/', 'ucraft911'],
    ['https://telegram.me/ucraft911', 'ucraft911'],
    ['https://t.me/s/ucraft911', 'ucraft911'],
    ['https://t.me/ucraft911?start=abc', 'ucraft911'],
    ['ＵＣｒａｆｔ９１１', 'UCraft911'], // full-width, from some mobile keyboards
    ['＠ucraft911', 'ucraft911'],
    ['ucraft​911', 'ucraft911'], // zero-width space copied out of a chat
    ['abcd', 'abcd'], // collectible usernames can be 4 characters
    ['a_b_c_d_e', 'a_b_c_d_e'],
    [`a${'b'.repeat(31)}`, `a${'b'.repeat(31)}`], // 32, the maximum
  ])('accepts %j as %j', (input, expected) => {
    expect(normalizeTelegramHandle(input)).toBe(expected);
  });

  it.each([
    '',
    '   ',
    '@',
    'abc', // too short
    `a${'b'.repeat(32)}`, // 33
    '1ucraft', // starts with a digit
    '_ucraft', // starts with an underscore
    'ucraft_', // ends with an underscore
    'uc raft',
    'uc-raft',
    'ucr@ft',
    '@@ucraft',
    'украфт911', // Cyrillic is not allowed in usernames
    'https://t.me/+AbCdEfGh', // an invite link, not a username
    'https://t.me/joinchat/AbCd',
    'https://example.com/ucraft911',
    '+998901234567', // a phone number
  ])('rejects %j', (input) => {
    expect(normalizeTelegramHandle(input)).toBeNull();
  });

  it('compares case-insensitively', () => {
    expect(sameHandle('UCraft911', 'ucraft911')).toBe(true);
    expect(sameHandle('ucraft911', 'ucraft912')).toBe(false);
    expect(sameHandle(null, 'x')).toBe(false);
    expect(sameHandle(undefined, undefined)).toBe(false);
    expect(handleKey('MiXeD')).toBe('mixed');
  });
});

describe('ids and tokens', () => {
  it('mints seven-digit ids that never start with zero', () => {
    for (let i = 0; i < 200; i++) {
      const id = mintRegistrantId(() => false);
      expect(isRegistrantId(id)).toBe(true);
    }
  });

  it('skips taken ids and gives up loudly when everything is taken', () => {
    let calls = 0;
    const id = mintRegistrantId(() => ++calls < 5);
    expect(calls).toBe(5);
    expect(isRegistrantId(id)).toBe(true);
    expect(() => mintRegistrantId(() => true)).toThrow(/64 attempts/);
  });

  it('mints 22-character base64url tokens', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const token = mintAccessToken();
      expect(isAccessToken(token)).toBe(true);
      seen.add(token);
    }
    expect(seen.size).toBe(200);
    expect(() => mintAccessToken(() => true)).toThrow();
  });

  it('rejects ids and tokens of the wrong shape', () => {
    expect(isRegistrantId('0123456')).toBe(false);
    expect(isRegistrantId('123456')).toBe(false);
    expect(isRegistrantId('12345678')).toBe(false);
    expect(isRegistrantId(1234567)).toBe(false);
    expect(isAccessToken('a'.repeat(21))).toBe(false);
    expect(isAccessToken(`${'a'.repeat(21)}+`)).toBe(false);
    expect(isAccessToken(null)).toBe(false);
  });
});

describe('clickPayUrl', () => {
  it('builds the Click checkout link with the public ids only', () => {
    const url = new URL(
      clickPayUrl({ registrantId: '4815162', amount: 49_000, returnUrl: 'https://ucraft.uz/en/grantfest/status/abc' }),
    );
    expect(`${url.origin}${url.pathname}`).toBe('https://my.click.uz/services/pay');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      service_id: String(click.serviceId),
      merchant_id: String(click.merchantId),
      amount: '49000.00',
      transaction_param: '4815162',
      return_url: 'https://ucraft.uz/en/grantfest/status/abc',
      merchant_user_id: String(click.merchantUserId),
    });
  });

  it('refuses a nonsense amount', () => {
    expect(() => clickPayUrl({ registrantId: '4815162', amount: 0, returnUrl: 'x' })).toThrow();
    expect(() => clickPayUrl({ registrantId: '4815162', amount: Number.NaN, returnUrl: 'x' })).toThrow();
  });
});

describe('urls', () => {
  it('builds absolute links from the public site url', () => {
    expect(siteUrl({})).toBe('https://ucraft.uz');
    expect(siteUrl({ NEXT_PUBLIC_SITE_URL: 'http://localhost:3000///' })).toBe('http://localhost:3000');
    expect(absoluteUrl('uz', '/grantfest/register', {})).toBe('https://ucraft.uz/uz/grantfest/register');
    expect(statusUrl('ru', 'TOKEN', {})).toBe('https://ucraft.uz/ru/grantfest/status/TOKEN');
    expect(botStartUrl('@SomeBot', 'tok')).toBe('https://t.me/SomeBot?start=tok');
    expect(botStartUrl('SomeBot')).toBe('https://t.me/SomeBot');
  });
});

describe('env', () => {
  it('trims secrets and treats blank as unset', () => {
    expect(clickSecret({ CLICK_SECRET_KEY: '  abc  ' })).toBe('abc');
    expect(clickSecret({ CLICK_SECRET_KEY: '   ' })).toBeNull();
    expect(clickSecret({})).toBeNull();
  });

  it('builds the bot config only when there is a token', () => {
    expect(botConfig({})).toBeNull();
    const cfg = botConfig({
      GRANTFEST_BOT_TOKEN: '123:abc',
      GRANTFEST_BOT_USERNAME: '@GrantBot',
      GRANTFEST_CHANNEL_ID: '-1001234567890',
      GRANTFEST_ADMIN_CHAT_IDS: '111, 222;333 111',
      GRANTFEST_TELEGRAM_API: 'http://127.0.0.1:9999/',
    });
    expect(cfg).toEqual({
      token: '123:abc',
      username: 'GrantBot',
      channelId: '-1001234567890',
      webhookSecret: null,
      adminChatIds: ['111', '222', '333'],
      apiBase: 'http://127.0.0.1:9999',
    });
    expect(botConfig({ GRANTFEST_BOT_TOKEN: 'x' })?.apiBase).toBe('https://api.telegram.org');
  });

  it('parses pasted id lists', () => {
    expect(parseIdList(undefined)).toEqual([]);
    expect(parseIdList(' 1,2 ;\n3 ')).toEqual(['1', '2', '3']);
  });

  it('disables the admin without a long enough password, and the export without a long key', () => {
    expect(adminPassword({ GRANTFEST_ADMIN_PASSWORD: 'short' })).toBeNull();
    expect(adminPassword({ GRANTFEST_ADMIN_PASSWORD: 'long-enough-pw' })).toBe('long-enough-pw');
    expect(exportKey({ GRANTFEST_EXPORT_KEY: 'x'.repeat(23) })).toBeNull();
    expect(exportKey({ GRANTFEST_EXPORT_KEY: 'x'.repeat(24) })).toBe('x'.repeat(24));
  });

  it('refuses to guess the data directory in production', () => {
    expect(() => dataDir({ NODE_ENV: 'production' })).toThrow(/GRANTFEST_DATA_DIR/);
    expect(dataDir({ NODE_ENV: 'production', GRANTFEST_DATA_DIR: '/var/lib/ucraft/grantfest' })).toMatch(
      /grantfest$/,
    );
    expect(dataDir({ NODE_ENV: 'development' })).toMatch(/data[\\/]grantfest$/);
  });

  it('keeps the data on the Railway volume, and refuses to run there without one', () => {
    const railway = { NODE_ENV: 'production', RAILWAY_ENVIRONMENT_ID: 'env-1' };
    // The volume alone is enough: the store goes in a folder on it.
    expect(dataDir({ ...railway, RAILWAY_VOLUME_MOUNT_PATH: '/data' })).toBe(path.resolve('/data', 'grantfest'));
    expect(dataDir({ ...railway, RAILWAY_VOLUME_MOUNT_PATH: '/data', GRANTFEST_DATA_DIR: '/data/gf' })).toBe(
      path.resolve('/data/gf'),
    );
    expect(dataDir({ ...railway, RAILWAY_VOLUME_MOUNT_PATH: '/data', GRANTFEST_DATA_DIR: '/data' })).toBe(
      path.resolve('/data'),
    );
    expect(dataDir({ ...railway, RAILWAY_VOLUME_MOUNT_PATH: '/data', GRANTFEST_DATA_DIR: '/data/..x' })).toBe(
      path.resolve('/data/..x'),
    );
    // No volume: the container disk is wiped by every deploy, so nothing is kept.
    expect(() => dataDir({ ...railway, GRANTFEST_DATA_DIR: '/data/grantfest' })).toThrow(/volume/);
    expect(() => dataDir({ NODE_ENV: 'production', RAILWAY_PROJECT_ID: 'p', GRANTFEST_DATA_DIR: '/x' })).toThrow(
      /volume/,
    );
    // A directory beside the volume rather than on it.
    for (const outside of ['/srv/grantfest', '/data-old/grantfest', '/data/../tmp']) {
      expect(() =>
        dataDir({ ...railway, RAILWAY_VOLUME_MOUNT_PATH: '/data', GRANTFEST_DATA_DIR: outside }),
      ).toThrow(/outside the Railway volume/);
    }
    // Off Railway the old rules hold.
    expect(dataDir({ NODE_ENV: 'production', GRANTFEST_DATA_DIR: '/var/lib/ucraft/grantfest' })).toBe(
      path.resolve('/var/lib/ucraft/grantfest'),
    );
  });
});

/* ── Status ─────────────────────────────────────────────────────────────── */

const NOW = Date.parse('2026-10-12T10:00:00Z');

function registrant(over: Partial<Registrant> = {}): Registrant {
  return {
    id: '4815162',
    token: 'T'.padEnd(22, 'x'),
    fullName: 'Test Person',
    telegram: 'tester',
    age: 17,
    locale: 'en',
    createdAt: '2026-10-11T10:00:00.000Z',
    updatedAt: '2026-10-11T10:00:00.000Z',
    amount: 49_000,
    status: 'unpaid',
    invites: [],
    ...over,
  };
}

function clickTxn(prepareId: number, status: ClickTxn['status'], preparedAtMs: number): ClickTxn {
  return {
    clickTransId: String(prepareId + 1),
    clickPaydocId: String(prepareId + 2),
    registrantId: '4815162',
    prepareId,
    amount: '49000',
    status,
    signTime: '2026-10-12 15:00:00',
    preparedAt: new Date(preparedAtMs).toISOString(),
  };
}

function invite(over: Partial<Invite> = {}): Invite {
  return {
    link: 'https://t.me/+abc',
    name: '4815162',
    createdAt: new Date(NOW - 60_000).toISOString(),
    expiresAt: new Date(NOW + 3_600_000).toISOString(),
    ...over,
  };
}

describe('displayStatus', () => {
  it('is paid only when the registrant is paid', () => {
    expect(displayStatus(registrant({ status: 'paid' }), [], NOW)).toBe('paid');
    expect(displayStatus(registrant(), [clickTxn(100_001, 'completed', NOW)], NOW)).toBe('unpaid');
  });

  it('reads a fresh prepare as pending and an abandoned one as unpaid', () => {
    expect(displayStatus(registrant(), [clickTxn(100_001, 'prepared', NOW - 60_000)], NOW)).toBe('pending');
    expect(
      displayStatus(registrant(), [clickTxn(100_001, 'prepared', NOW - PENDING_WINDOW_MS - 1)], NOW),
    ).toBe('unpaid');
  });

  it('follows the newest attempt by prepare id, not by list order', () => {
    const older = clickTxn(100_001, 'prepared', NOW - 60_000);
    const newer = clickTxn(100_002, 'cancelled', NOW - 30_000);
    expect(latestTxn([newer, older])).toBe(newer);
    expect(displayStatus(registrant(), [newer, older], NOW)).toBe('failed');
    expect(displayStatus(registrant(), [], NOW)).toBe('unpaid');
  });
});

describe('invites', () => {
  it('is usable only when unrevoked, unused and unexpired', () => {
    expect(inviteUsable(invite(), NOW)).toBe(true);
    expect(inviteUsable(invite({ revokedAt: new Date(NOW).toISOString() }), NOW)).toBe(false);
    expect(inviteUsable(invite({ usedAt: new Date(NOW).toISOString(), usedBy: 1 }), NOW)).toBe(false);
    expect(inviteUsable(invite({ expiresAt: new Date(NOW).toISOString() }), NOW)).toBe(false);
  });

  it('picks the newest usable invite', () => {
    const a = invite({ link: 'https://t.me/+a' });
    const b = invite({ link: 'https://t.me/+b' });
    const c = invite({ link: 'https://t.me/+c', revokedAt: new Date(NOW).toISOString() });
    expect(currentInvite(registrant({ invites: [a, b, c] }), NOW)?.link).toBe('https://t.me/+b');
    expect(currentInvite(registrant({ invites: [c] }), NOW)).toBeUndefined();
  });
});

describe('paymentAllowed', () => {
  const late = gfPaymentCutoffMs + 1;

  it('never for a registrant who has already paid', () => {
    expect(paymentAllowed(registrant({ status: 'paid' }), NOW)).toBe(false);
    expect(paymentAllowed(registrant({ status: 'paid', test: true }), NOW)).toBe(false);
  });

  it('inside the window for everybody, after it only for tests and admin overrides', () => {
    expect(paymentAllowed(registrant(), NOW)).toBe(true);
    expect(paymentAllowed(registrant(), late)).toBe(false);
    expect(paymentAllowed(registrant({ test: true }), late)).toBe(true);
    expect(paymentAllowed(registrant({ allowLate: true }), late)).toBe(true);
  });
});

describe('paymentOffered', () => {
  it('stops offering a new checkout at the announced deadline, while Click keeps its grace', () => {
    const grace = gfDeadlineMs + 60_000;
    expect(paymentOffered(registrant(), gfDeadlineMs)).toBe(true);
    expect(paymentOffered(registrant(), gfDeadlineMs + 1)).toBe(false);
    // Click may still prepare a checkout opened at 23:59; nothing offers a new one.
    expect(paymentAllowed(registrant(), grace)).toBe(true);
    expect(paymentOffered(registrant(), grace)).toBe(false);
  });

  it('offers one to a test registration or an admin override after both, never to the paid', () => {
    const late = gfPaymentCutoffMs + 1;
    expect(paymentOffered(registrant({ test: true }), late)).toBe(true);
    expect(paymentOffered(registrant({ allowLate: true }), late)).toBe(true);
    expect(paymentOffered(registrant({ status: 'paid', test: true }), NOW)).toBe(false);
  });
});

/* ── Admin session ─────────────────────────────────────────────────────── */

describe('admin session', () => {
  const PW = 'correct horse battery staple';

  it('verifies its own cookie and nothing else', () => {
    const cookie = signAdminSession(PW, NOW);
    expect(verifyAdminSession(cookie, PW, NOW)).toBe(true);
    expect(verifyAdminSession(cookie, `${PW}!`, NOW)).toBe(false);
    expect(verifyAdminSession(cookie, null, NOW)).toBe(false);
    expect(verifyAdminSession(undefined, PW, NOW)).toBe(false);
    expect(verifyAdminSession('garbage', PW, NOW)).toBe(false);
  });

  it('expires, and refuses a cookie minted beyond any real session', () => {
    const cookie = signAdminSession(PW, NOW);
    expect(verifyAdminSession(cookie, PW, NOW + ADMIN_SESSION_MS + 1)).toBe(false);
    const future = signAdminSession(PW, NOW + 7 * ADMIN_SESSION_MS);
    expect(verifyAdminSession(future, PW, NOW)).toBe(false);
  });

  it('refuses a tampered expiry or signature', () => {
    const cookie = signAdminSession(PW, NOW);
    const [exp, mac] = cookie.split('.');
    expect(verifyAdminSession(`${Number(exp) + 1000}.${mac}`, PW, NOW)).toBe(false);
    // The FIRST character: the last one of a 43-char base64url digest carries
    // two padding bits, so flipping only those decodes to the same bytes.
    const flipped = (mac.startsWith('A') ? 'B' : 'A') + mac.slice(1);
    expect(verifyAdminSession(`${exp}.${flipped}`, PW, NOW)).toBe(false);
  });

  it('matches passwords exactly, and refuses absurd input', () => {
    expect(passwordMatches(PW, PW)).toBe(true);
    expect(passwordMatches(PW.toUpperCase(), PW)).toBe(false);
    expect(passwordMatches('', PW)).toBe(false);
    expect(passwordMatches(PW, null)).toBe(false);
    expect(passwordMatches(42, PW)).toBe(false);
    expect(passwordMatches('x'.repeat(513), 'x'.repeat(513))).toBe(false);
  });
});
