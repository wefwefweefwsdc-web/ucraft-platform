import { describe, expect, it, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ID_ALPHABET,
  ID_BODY_LENGTH,
  formatApplicationId,
  isApplicationId,
  mintApplicationId,
  normalizeId,
} from './applicationId';
import { RATE_LIMIT_MAX, rateLimit, resetRateLimit, clientIp } from './rateLimit';
import { appendUrl, sheetsConfig } from './sheets';
import { chunkMessage } from './telegram';
import { SHEET_COLUMNS, buildSheetRow, tashkentTimestamp } from './sheetRow';
import { normalizePhone, normalizeTelegram, namesMatch } from './normalize';
import { saveLocaleHandoff, takeLocaleHandoff } from './draft';
import { FORM_LIST } from '@/forms';
import { youtubeEmbedUrl, youtubeGuides } from '@/config/paymentVideos';
import { camp, campDate, deadlineDate, deadlineMs } from '@/config/camp';

describe('application ids', () => {
  it('excludes the four ambiguous letters', () => {
    for (const letter of ['I', 'L', 'O', 'U']) {
      expect(ID_ALPHABET).not.toContain(letter);
    }
    expect(ID_ALPHABET).toHaveLength(32);
  });

  it('is unbiased: 32 divides 256', () => {
    expect(256 % ID_ALPHABET.length).toBe(0);
  });

  it('mints ids that validate', () => {
    for (let i = 0; i < 200; i += 1) {
      const id = mintApplicationId('UCF');
      expect(id).toMatch(new RegExp(`^UCF-[${ID_ALPHABET}]{${ID_BODY_LENGTH}}$`));
      expect(isApplicationId(id)).toBe(true);
    }
  });

  it('gives every category its own prefix', () => {
    const prefixes = FORM_LIST.map((f) => f.idPrefix);
    expect(new Set(prefixes).size).toBe(FORM_LIST.length);
  });

  it('never mints a prefix containing I, L or O', () => {
    // normalizeId folds those letters globally; a prefix containing one would
    // be silently rewritten and the row would become unfindable.
    for (const spec of FORM_LIST) {
      expect(spec.idPrefix).not.toMatch(/[ILO]/);
    }
  });

  it('finds a row typed on a Cyrillic keyboard', () => {
    // Cyrillic Es, Ka, Em and Ha: visually identical, different code points.
    const typed = 'UСF-4К7М2Х';
    expect(normalizeId(typed)).toBe(normalizeId('UCF-4K7M2X'));
    expect(isApplicationId(typed)).toBe(true);
  });

  it('repairs the classic misreads', () => {
    expect(normalizeId('ucf-4k7m2q')).toBe('UCF4K7M2Q');
    expect(normalizeId('UCF 4K7M2Q')).toBe('UCF4K7M2Q');
    expect(normalizeId('UCFO1I2L3')).toBe('UCF011213');
  });

  it('leaves an unrecognisable id alone rather than inventing one', () => {
    expect(formatApplicationId('not an id')).toBe('NOT AN ID');
    expect(formatApplicationId('ucf4k7m2q')).toBe('UCF-4K7M2Q');
  });
});

describe('rate limit', () => {
  beforeEach(resetRateLimit);

  it('allows the first 30 and blocks the 31st', () => {
    for (let i = 0; i < RATE_LIMIT_MAX; i += 1) {
      expect(rateLimit('1.2.3.4').ok).toBe(true);
    }
    const blocked = rateLimit('1.2.3.4');
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('keeps buckets separate', () => {
    for (let i = 0; i < RATE_LIMIT_MAX; i += 1) rateLimit('1.2.3.4');
    expect(rateLimit('5.6.7.8').ok).toBe(true);
  });

  it('forgets hits once the window passes', () => {
    const start = 1_000_000;
    for (let i = 0; i < RATE_LIMIT_MAX; i += 1) rateLimit('a', { now: start });
    expect(rateLimit('a', { now: start }).ok).toBe(false);
    expect(rateLimit('a', { now: start + 60 * 60 * 1000 + 1 }).ok).toBe(true);
  });

  it('reads the client, not the proxy, out of x-forwarded-for', () => {
    const headers = new Headers({ 'x-forwarded-for': '84.54.1.9, 10.0.0.1, 172.16.0.2' });
    expect(clientIp(headers)).toBe('84.54.1.9');
    expect(clientIp(new Headers())).toBe('unknown');
  });
});

describe('sheets', () => {
  it('always appends as RAW so an essay cannot become a formula', () => {
    const url = appendUrl('sheet-id', 'Applications');
    expect(url).toContain('valueInputOption=RAW');
    expect(url).not.toContain('USER_ENTERED');
    expect(url).toContain('insertDataOption=INSERT_ROWS');
    expect(url).toContain('Applications!A1:append');
  });

  it('encodes a tab name containing a space', () => {
    expect(appendUrl('s', 'Camp 2026')).toContain('Camp%202026!A1:append');
  });

  it('is null until every credential is present', () => {
    expect(sheetsConfig({})).toBeNull();
    expect(
      sheetsConfig({
        GOOGLE_CLIENT_EMAIL: 'a@b.iam.gserviceaccount.com',
        GOOGLE_SHEET_ID: 'x',
      }),
    ).toBeNull();

    const config = sheetsConfig({
      GOOGLE_CLIENT_EMAIL: 'a@b.iam.gserviceaccount.com',
      GOOGLE_SHEET_ID: 'x',
      GOOGLE_PRIVATE_KEY_B64: Buffer.from('-----BEGIN PRIVATE KEY-----\nkey\n').toString('base64'),
    });
    expect(config?.privateKey).toContain('BEGIN PRIVATE KEY');
    expect(config?.tab).toBe('Applications');
  });

  /**
   * A guard on a formula that lives outside the type system.
   *
   * Because we append with insertDataOption=INSERT_ROWS above, Google rewrites
   * any direct `Applications!$A$2` style reference every time a row is inserted.
   * The Lookup tab's FILTER therefore walks one row away from the data per
   * application — silently, with no error, just "not found" for applicants who
   * are sitting in the sheet. INDIRECT builds the reference from text at
   * evaluation time, so there is nothing for Sheets to rewrite.
   *
   * That is a comment in setup-sheet.mjs too, but a comment does not fail a
   * build, and this particular mistake costs someone their application.
   */
  it('points the Lookup tab at the data through INDIRECT, never directly', () => {
    const script = readFileSync(
      new URL('../../scripts/setup-sheet.mjs', import.meta.url),
      'utf8',
    );
    expect(script.match(/INDIRECT\("'\$\{tab\}'![^"]+"\)/g) ?? []).toHaveLength(3);
    // Nothing may reference the tab outside an INDIRECT() wrapper.
    expect(script.replace(/INDIRECT\("[^"]*"\)/g, '')).not.toContain("'${tab}'!");
  });
});

describe('telegram chunking', () => {
  it('leaves a short message alone', () => {
    expect(chunkMessage('hello')).toEqual(['hello']);
  });

  it('splits on line boundaries and loses nothing', () => {
    const text = Array.from({ length: 400 }, (_, i) => `line ${i}`).join('\n');
    const chunks = chunkMessage(text, 200);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(200);
    expect(chunks.join('\n')).toBe(text);
  });

  it('hard-splits a single line longer than the limit', () => {
    const chunks = chunkMessage('x'.repeat(500), 200);
    expect(chunks).toHaveLength(3);
    expect(chunks.join('')).toBe('x'.repeat(500));
  });
});

describe('sheet row', () => {
  const at = new Date('2026-08-04T18:15:12Z');
  const meta = { applicationId: 'UCF-000000', locale: 'en', submittedAt: at };

  it('matches the header width for every category', () => {
    for (const spec of FORM_LIST) {
      expect(buildSheetRow(spec, {}, meta)).toHaveLength(SHEET_COLUMNS.length);
    }
  });

  it('collects no diagnostics on minors', () => {
    for (const banned of ['IPHash', 'UserAgent', 'RequestID', 'IP', 'Passport']) {
      expect(SHEET_COLUMNS).not.toContain(banned);
    }
  });

  it('stamps Tashkent local time, not UTC', () => {
    expect(tashkentTimestamp(at)).toBe('2026-08-04 23:15:12');
  });

  it('tallies only the declarations this applicant was shown', () => {
    const spec = FORM_LIST[0];
    const tally = (values: Record<string, unknown>) =>
      buildSheetRow(spec, values, meta)[SHEET_COLUMNS.indexOf('ConsentsAll')];

    const adult = `${new Date().getUTCFullYear() - 20}-01-01`;
    const minor = `${new Date().getUTCFullYear() - 16}-01-01`;

    // The guardian clause is not counted against someone who never saw it.
    expect(tally({ dob: adult })).toBe('0/10');
    expect(tally({ dob: minor })).toBe('0/11');
  });

  it('writes a formula-shaped essay as text in the essay column', () => {
    const attack = '=HYPERLINK("http://evil","click")';
    const row = buildSheetRow(FORM_LIST[0], { essay1: attack }, meta);
    // The value passes through untouched; RAW is what stops Sheets evaluating it.
    expect(row[SHEET_COLUMNS.indexOf('Essay1')]).toBe(attack);
  });
});

describe('input normalisation', () => {
  it('lands every phone shape on E.164', () => {
    expect(normalizePhone('90 123 45 67')).toBe('+998901234567');
    expect(normalizePhone('+998 90 123 45 67')).toBe('+998901234567');
    expect(normalizePhone('998901234567')).toBe('+998901234567');
    expect(normalizePhone('00998901234567')).toBe('+998901234567');
  });

  it('accepts every way people write a telegram handle', () => {
    for (const input of ['ucraftedu', '@ucraftedu', 't.me/ucraftedu', 'https://t.me/ucraftedu?x=1']) {
      expect(normalizeTelegram(input)).toBe('@ucraftedu');
    }
  });

  it('matches a signature past casing and stray spaces', () => {
    expect(namesMatch('  Aziz   Karimov ', 'aziz karimov')).toBe(true);
    expect(namesMatch('Aziz Karimov', 'Aziza Karimova')).toBe(false);
  });
});

describe('locale handoff', () => {
  /**
   * The one path allowed to restore answers without asking. It is safe only
   * because it is single-use and short-lived, so those two properties are what
   * these tests are actually defending — if the marker ever survived a read or
   * a refresh, it would become a silent restore on a shared school computer.
   */
  class MemoryStorage {
    map = new Map<string, string>();
    getItem(key: string) {
      return this.map.get(key) ?? null;
    }
    setItem(key: string, value: string) {
      this.map.set(key, value);
    }
    removeItem(key: string) {
      this.map.delete(key);
    }
  }

  const host = globalThis as unknown as { window?: { sessionStorage: unknown } };
  let store: MemoryStorage;

  beforeEach(() => {
    store = new MemoryStorage();
    host.window = { sessionStorage: store };
  });

  it('carries the step and the started flag across the switch', () => {
    saveLocaleHandoff({ category: 'fully', step: 3, started: true });
    expect(takeLocaleHandoff('fully')).toMatchObject({ step: 3, started: true });
  });

  it('is consumed on read, so a later refresh gets the banner instead', () => {
    saveLocaleHandoff({ category: 'fully', step: 3, started: true });
    takeLocaleHandoff('fully');
    expect(takeLocaleHandoff('fully')).toBeNull();
    expect(store.map.size).toBe(0);
  });

  it('ignores a marker left by a different form', () => {
    saveLocaleHandoff({ category: 'partially', step: 2, started: true });
    expect(takeLocaleHandoff('self')).toBeNull();
  });

  it('ignores a marker older than a minute', () => {
    // A navigation that never completed: the tab was left open, someone came
    // back tomorrow. Restoring there is exactly what rule 1 forbids.
    store.setItem(
      'ucraft:localeHandoff',
      JSON.stringify({ category: 'fully', step: 4, started: true, at: Date.now() - 61_000 }),
    );
    expect(takeLocaleHandoff('fully')).toBeNull();
  });

  it('degrades to no handoff when storage throws', () => {
    // Safari private mode and managed school profiles. The switch must still
    // navigate; landing on step 1 is a worse outcome, not a broken one.
    host.window = {
      sessionStorage: {
        getItem() {
          throw new Error('denied');
        },
        setItem() {
          throw new Error('denied');
        },
        removeItem() {
          throw new Error('denied');
        },
      },
    };
    expect(() => saveLocaleHandoff({ category: 'fully', step: 1, started: true })).not.toThrow();
    expect(takeLocaleHandoff('fully')).toBeNull();
  });
});

describe('payment guides', () => {
  /**
   * The four ids arrived as pasted share links — `.../shorts/ID?si=TRACKING`.
   * The two failure modes of transcribing those by hand are keeping the `?si=`
   * tail and dropping a trailing character, and neither one errors: the page
   * renders a facade that opens onto "Video unavailable", on the exact screen
   * where someone is trying to pay us.
   *
   * A YouTube id is exactly 11 characters of [A-Za-z0-9_-].
   */
  it('carries a well-formed YouTube id for every payment method', () => {
    for (const method of ['uzum', 'payme', 'paynet', 'ipak'] as const) {
      expect(youtubeGuides[method], `${method} has no guide`).toMatch(/^[A-Za-z0-9_-]{11}$/);
    }
  });

  it('embeds through the no-cookie host and never sets one before play', () => {
    // youtube.com/embed writes tracking cookies on load. The facade means the
    // request only happens on click, and the -nocookie host means even then it
    // is the reduced-tracking player.
    const url = youtubeEmbedUrl('jzgrNox5B-M');
    expect(url.startsWith('https://www.youtube-nocookie.com/embed/')).toBe(true);
    expect(url).toContain('autoplay=1');
  });
});

describe('the application deadline', () => {
  it('expires at 23:59 Asia/Tashkent on the configured day', () => {
    expect(deadlineDate).toBeInstanceOf(Date);
    // Asserted through a formatter rather than against a hard-coded UTC instant,
    // so this still means something after the organiser moves the date.
    const local = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tashkent',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(deadlineDate!);
    expect(local).toBe(`${camp.applicationDeadline}, 23:59`);
    expect(deadlineMs).toBe(deadlineDate!.getTime());
  });

  /**
   * The regression guard for the bug that took every button on the site down.
   *
   * `campDate()` returns a new Date each call, so calling it during render and
   * listing the result in a useEffect dependency array re-runs the effect every
   * render. The effect set state, so it looped until React hit its 50-update
   * ceiling — and a React stuck re-rendering cannot commit a route transition,
   * which meant every link fetched its payload and then did nothing at all. In a
   * production build, silently.
   *
   * This is a source assertion because no runtime test would catch it: the suite
   * is node-environment with no renderer, and `react-hooks/exhaustive-deps`
   * would have actively *demanded* the dependency that caused it. The rule
   * checks that deps are complete, not that they are stable.
   */
  it('is never recomputed during a render in the countdown', () => {
    const src = readFileSync('src/components/home/Countdown.tsx', 'utf8');
    expect(src).not.toMatch(/campDate\s*\(/);
    expect(src).toMatch(/deadlineMs/);
  });
});
