import { describe, expect, it, beforeEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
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
import { chunkMessage, parseChatIds, sendTelegram, telegramConfig } from './telegram';
import { SHEET_COLUMNS, alignToHeader, buildSheetRow, tashkentTimestamp } from './sheetRow';
import { normalizePhone, normalizeTelegram, namesMatch } from './normalize';
import {
  ACCEPTED_RECEIPT_TYPES,
  MAX_RECEIPT_BYTES,
  isAcceptedReceipt,
  isReceiptRef,
  mintReceiptRef,
} from './receipt';
import { saveLocaleHandoff, takeLocaleHandoff } from './draft';
import { FORM_LIST } from '@/forms';
import { youtubeEmbedUrl, youtubeGuides } from '@/config/paymentVideos';
import {
  bank,
  camp,
  campDate,
  campDateRange,
  campEndDate,
  campLongDate,
  campLongDateTime,
  campStartDate,
  deadlineDate,
  deadlineMs,
  selfFundedDeadlineDate,
  selfFundedDeadlineMs,
  groupAccount,
} from '@/config/camp';
import { ageFromDob, dobBounds } from '@/forms/shared';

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

  it('prefers the x-real-ip the proxy wrote over the forwarded chain', () => {
    const headers = new Headers({
      'x-real-ip': '84.54.1.9',
      'x-forwarded-for': '9.9.9.9, 84.54.1.9',
    });
    expect(clientIp(headers)).toBe('84.54.1.9');
    expect(clientIp(new Headers({ 'x-real-ip': '  ' }))).toBe('unknown');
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

describe('telegram recipients', () => {
  const env = (chatId?: string) => ({ TELEGRAM_BOT_TOKEN: 'tok', TELEGRAM_CHAT_ID: chatId });

  it('reads one id, several ids, and the ways they get pasted', () => {
    expect(parseChatIds('1000000001')).toEqual(['1000000001']);
    expect(parseChatIds('1000000001,1000000002')).toEqual(['1000000001', '1000000002']);
    // Pasted out of a chat message: spaces after commas, a stray newline, a
    // semicolon from someone who assumed it was a list of statements.
    expect(parseChatIds(' 1000000001, 1000000002 \n-1001234567890 ; 42 ')).toEqual([
      '1000000001',
      '1000000002',
      '-1001234567890',
      '42',
    ]);
  });

  it('never notifies the same chat twice for one application', () => {
    expect(parseChatIds('1000000001,1000000001')).toEqual(['1000000001']);
  });

  it('is absent, not empty, when nothing is configured', () => {
    // The distinction decides whether route.ts 502s or pretends it stored
    // something. A config object with an empty recipient list would report a
    // sink that cannot deliver anything.
    expect(telegramConfig(env(undefined))).toBeNull();
    expect(telegramConfig(env('   '))).toBeNull();
    expect(telegramConfig(env(', ,'))).toBeNull();
    expect(telegramConfig({ TELEGRAM_CHAT_ID: '1000000001' })).toBeNull();
    expect(telegramConfig(env('1000000001'))).toEqual({
      token: 'tok',
      chatIds: ['1000000001'],
    });
  });

  /**
   * The reason this is a test and not a comment.
   *
   * `sendTelegram` returning false makes route.ts answer 502, which throws the
   * applicant's three essays back at them behind a retry button. With more than
   * one recipient, an all-must-succeed rule would mean any operator who blocks
   * the bot or deletes the chat starts failing *other people's* applications —
   * and every person added to the list would make that more likely, which is the
   * exact opposite of what adding them is for.
   */
  it('counts an application as delivered if any one operator received it', async () => {
    const attempted: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init: { body: string }) => {
      const { chat_id } = JSON.parse(init.body);
      attempted.push(chat_id);
      // The second operator has blocked the bot. Telegram answers 403.
      return { ok: chat_id !== 'blocked', status: chat_id === 'blocked' ? 403 : 200 };
    }) as unknown as typeof fetch;

    try {
      const config = { token: 'tok', chatIds: ['good', 'blocked'] };
      await expect(sendTelegram(config, 'an application')).resolves.toBe(true);
      expect(attempted.sort()).toEqual(['blocked', 'good']);

      // Everyone failing is still a failure — that is a real 502.
      await expect(
        sendTelegram({ token: 'tok', chatIds: ['blocked'] }, 'an application'),
      ).resolves.toBe(false);
    } finally {
      globalThis.fetch = original;
    }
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

  it('carries the receipt reference and says a receipt arrived', () => {
    const spec = FORM_LIST[0];
    const row = buildSheetRow(spec, { receipt: 'RCP-8T3V' }, meta);
    expect(row[SHEET_COLUMNS.indexOf('ReceiptRef')]).toBe('RCP-8T3V');
    // Not "Paid" — nobody has looked at the bank statement. It states what this
    // server actually knows, and an operator overwrites it after checking.
    expect(row[SHEET_COLUMNS.indexOf('PaymentStatus')]).toBe('Receipt uploaded — verify');
    expect(buildSheetRow(spec, {}, meta)[SHEET_COLUMNS.indexOf('PaymentStatus')]).toBe('Unpaid');
  });

  it('keeps ReceiptRef last so rows written before it still line up', () => {
    // `insertDataOption=INSERT_ROWS` writes by position. The sheet already holds
    // applications from before this column existed; anywhere but the end and
    // every value after it lands one cell right of its header, in new rows only,
    // which looks correct until somebody scrolls.
    expect(SHEET_COLUMNS[SHEET_COLUMNS.length - 1]).toBe('ReceiptRef');
  });
});

describe('aligning a row to the sheet header', () => {
  const at = new Date('2026-08-04T18:15:12Z');
  const meta = { applicationId: 'UCF-4K7M2Q', locale: 'en', submittedAt: at };
  const row = () => buildSheetRow(FORM_LIST[0], { fullName: 'Nilufar Qanbarova' }, meta);

  /** The header as it stands when nobody has touched the sheet. */
  const pristine = [...SHEET_COLUMNS];

  const cellUnder = (header: string[], out: string[], name: string) =>
    out[header.indexOf(name)];

  it('is a no-op against the header the code expects', () => {
    expect(alignToHeader(pristine, row())).toEqual(row());
  });

  it('survives the column somebody inserted at B on 7 August 2026', () => {
    // This is the real incident, reproduced. Inserting "No" through the Sheets
    // UI moved the header and the existing rows right together, so the sheet
    // looked fine while every new row went in one cell to the left of its
    // heading — two applicants landed with PaymentStatus under Locale.
    const header = ['Timestamp', 'No', ...SHEET_COLUMNS.slice(1)];
    const out = alignToHeader(header, row()) as string[];

    expect(out).not.toBeNull();
    expect(cellUnder(header, out, 'ApplicationID')).toBe('UCF-4K7M2Q');
    expect(cellUnder(header, out, 'FullName')).toBe('Nilufar Qanbarova');
    expect(cellUnder(header, out, 'Locale')).toBe('en');
    expect(cellUnder(header, out, 'PaymentStatus')).toBe('Unpaid');
    // The operators' own column is theirs; we write nothing into it.
    expect(out[1]).toBe('');
  });

  it('places a column the sheet has no heading for yet, rather than dropping it', () => {
    // The window between deploying a new column and running `setup:sheet`. The
    // value goes exactly where that script will write the heading.
    const header = SHEET_COLUMNS.slice(0, -1) as unknown as string[];
    const out = alignToHeader(header, row()) as string[];

    expect(out).not.toBeNull();
    expect(out).toHaveLength(SHEET_COLUMNS.length);
    expect(out[SHEET_COLUMNS.length - 1]).toBe(
      row()[SHEET_COLUMNS.indexOf('ReceiptRef')],
    );
  });

  it('handles reordered and duplicated headings', () => {
    const header = ['ApplicationID', 'Timestamp', 'Category', 'Timestamp', ...SHEET_COLUMNS.slice(3)];
    const out = alignToHeader(header, row()) as string[];

    expect(out[0]).toBe('UCF-4K7M2Q');
    expect(out[1]).toBe(tashkentTimestamp(at));
    // The second "Timestamp" is not a second place to write it. A duplicated
    // heading is a mistake in the sheet, not an instruction to copy a value.
    expect(out[3]).toBe('');
  });

  it('refuses a header it cannot recognise instead of guessing', () => {
    // Each of these would scatter forty values across a handful of columns if
    // it were trusted. Returning null makes the caller fall back to the
    // positional write, which is no worse than the behaviour it replaced.
    expect(alignToHeader([], row())).toBeNull();
    expect(alignToHeader(['Timestamp', 'ApplicationID'], row())).toBeNull();
    expect(alignToHeader(['a', 'b', 'c'], row())).toBeNull();
    // Anchors missing, even though the width is right.
    expect(alignToHeader(SHEET_COLUMNS.slice(3) as unknown as string[], row())).toBeNull();
  });

  it('does not let a formula-shaped essay change columns', () => {
    const attack = '=HYPERLINK("http://evil","click")';
    const header = ['Timestamp', 'No', ...SHEET_COLUMNS.slice(1)];
    const built = buildSheetRow(FORM_LIST[0], { essay1: attack }, meta);
    const out = alignToHeader(header, built) as string[];
    expect(cellUnder(header, out, 'Essay1')).toBe(attack);
  });
});

describe('receipts', () => {
  it('accepts the formats a phone actually produces', () => {
    for (const type of ACCEPTED_RECEIPT_TYPES) {
      expect(isAcceptedReceipt(type, 'receipt'), type).toBe(true);
    }
    expect(isAcceptedReceipt('IMAGE/JPEG', 'x')).toBe(true);
  });

  it('falls back to the extension only when the browser declared nothing', () => {
    // Several Android browsers hand over `type === ''`.
    expect(isAcceptedReceipt('', 'payment.HEIC')).toBe(true);
    expect(isAcceptedReceipt('', 'statement.pdf')).toBe(true);
    expect(isAcceptedReceipt('', 'notes.txt')).toBe(false);
    // A file that positively declares itself something else is not rescued by
    // being named .jpg.
    expect(isAcceptedReceipt('application/x-msdownload', 'receipt.jpg')).toBe(false);
    expect(isAcceptedReceipt('text/html', 'receipt.png')).toBe(false);
  });

  it('mints references an operator can read down a phone line', () => {
    for (let i = 0; i < 200; i += 1) {
      const ref = mintReceiptRef();
      expect(isReceiptRef(ref)).toBe(true);
      // No I, L, O or U — the characters misread as 1, 1, 0 and each other.
      expect(ref.slice(4)).toMatch(new RegExp(`^[${ID_ALPHABET}]{4}$`));
    }
  });

  it('reads a reference back however it was retyped', () => {
    expect(isReceiptRef(' rcp-8t3v ')).toBe(true);
    expect(isReceiptRef('RCP-8T3')).toBe(false);
    expect(isReceiptRef('RCP8T3V')).toBe(false);
    expect(isReceiptRef('')).toBe(false);
  });

  it('stays under the proxy limit it has to fit through', () => {
    // deploy/nginx-ucraft.conf sizes `location /api/receipt` from this constant.
    // If they disagree the request dies at nginx, where no code here can explain
    // it and the browser sees only a reset connection.
    expect(MAX_RECEIPT_BYTES).toBe(4 * 1024 * 1024);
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

describe('where the money is sent', () => {
  /**
   * Both of these arrive the same way — digits pasted into a Telegram message
   * and retyped into a config file — and both fail the same way if a pair is
   * transposed: the transfer succeeds, to somebody else, and nobody involved
   * can get it back. A test is the only check that runs every time.
   */
  it('holds an account number and a card, digits only', () => {
    expect(bank.accountNumber).toMatch(/^\d{20}$/);
    expect(bank.cardNumber).toMatch(/^\d{16}$/);
    expect(bank.mfo).toMatch(/^\d{5}$/);
  });

  /**
   * `9860` is the HUMO issuer range — the network the site names on the card,
   * and the one an applicant has to pick in their app before typing anything.
   * If the organiser ever sends an Uzcard (`8600`) instead, this fails rather
   * than letting the page label it HUMO.
   */
  it('is a HUMO card, and says so', () => {
    expect(bank.cardNumber.startsWith('9860')).toBe(true);
    expect(bank.cardNetwork).toBe('HUMO');
  });

  /**
   * Luhn. The check digit exists precisely to catch a single wrong digit and
   * almost every transposition of an adjacent pair, which is exactly the damage
   * a human transcription does. It caught nothing when the card was added on
   * 7 August 2026 — the number was right — and that is the point: it is here
   * for the next one.
   */
  it('carries a card number that passes its own check digit', () => {
    const digits = [...bank.cardNumber].map(Number).reverse();
    const sum = digits.reduce((total, d, i) => {
      if (i % 2 === 0) return total + d;
      const doubled = d * 2;
      return total + (doubled > 9 ? doubled - 9 : doubled);
    }, 0);

    expect(sum % 10, `${bank.cardNumber} is not a valid card number`).toBe(0);
  });

  /**
   * The one rule the whole payment page is built on: grouped for the eye,
   * unspaced for the clipboard. A card field rejects a pasted value containing
   * spaces outright, and on a phone that error message reads as "your card is
   * wrong" rather than "our website put spaces in it".
   */
  it('groups both numbers in fours for display only', () => {
    expect(groupAccount(bank.accountNumber)).toBe('2020 6000 9628 4922 3400');
    expect(groupAccount(bank.cardNumber)).toBe('9860 1701 1781 9434');

    for (const raw of [bank.accountNumber, bank.cardNumber]) {
      expect(raw).not.toContain(' ');
      expect(groupAccount(raw).replace(/ /g, '')).toBe(raw);
    }
  });

  /**
   * Every Uzbek card app shows the recipient's name before the transfer
   * commits, and the site tells applicants to check it — so whatever it tells
   * them to look for has to survive being rendered by an app nobody here
   * controls.
   *
   * The full name does not. `accountHolder` is surname-first and `cardHolder`
   * is given-name-first, because that is how the organiser supplied them, and a
   * HUMO screen may show either ordering or abbreviate one part to an initial.
   * The surname is the only substring that survives all of it, which is why
   * `holderSurname` exists and why both names must contain it: the two are
   * displayed forty pixels apart on /payment, and the check that guards a
   * mistyped digit is written against this one string.
   */
  it('anchors the recipient check on a surname both names carry', () => {
    for (const name of [bank.accountHolder, bank.cardHolder, bank.holderSurname]) {
      expect(name.trim()).toBe(name);
      expect(name).not.toBe('');
      expect(name).toBe(name.toUpperCase());
    }
    expect(bank.accountHolder).toContain(bank.holderSurname);
    expect(bank.cardHolder).toContain(bank.holderSurname);
    // A surname of "A" would pass the two lines above and check nothing.
    expect(bank.holderSurname.length).toBeGreaterThanOrEqual(4);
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
   *
   * A method with no guide at all is a legitimate state, not a hole in the
   * config — Payme's link was withdrawn on 7 August 2026 after YouTube deleted
   * the second video the organiser supplied, and the card falls back to its
   * placeholder plus the written steps. So this checks the ids that are here,
   * and deliberately does not demand four of them; asserting Payme's absence
   * would mean the suite goes red on the day a working link finally arrives.
   */
  it('carries a well-formed YouTube id wherever it carries one', () => {
    const guides = Object.entries(youtubeGuides);
    expect(guides.length).toBeGreaterThan(0);

    for (const [method, id] of guides) {
      expect(id, `${method} has a malformed guide id`).toMatch(/^[A-Za-z0-9_-]{11}$/);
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
  /** `2026-08-21T13:00` → the same, as Asia/Tashkent reads the resolved Date. */
  const localMinute = (d: Date) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tashkent',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
      .format(d)
      .replace(', ', 'T');

  /** What a config value is supposed to mean: a bare date is the end of its day. */
  const expected = (value: string) => (value.includes('T') ? value : `${value}T23:59`);

  it('lands on the exact minute the organiser named, Asia/Tashkent', () => {
    expect(deadlineDate).toBeInstanceOf(Date);
    // Asserted through a formatter rather than against a hard-coded UTC instant,
    // so this still means something after the organiser moves the date.
    expect(localMinute(deadlineDate!)).toBe(expected(camp.applicationDeadline!));
    expect(deadlineMs).toBe(deadlineDate!.getTime());
  });

  /**
   * The deadline stopped being an end-of-day one on 18 August 2026.
   *
   * `campDate` defaults a bare `YYYY-MM-DD` to 23:59:59, which is right for a
   * deadline written as a date and silently wrong for one written as 13:00.
   * Dropping the `T13:00` off the config value would not fail a type check, a
   * build, or any other test in this file — it would just hand every applicant
   * eleven extra hours that the interview schedule does not have.
   */
  it('keeps the hour the funded categories close at', () => {
    expect(camp.applicationDeadline).toContain('T');
    expect(localMinute(deadlineDate!)).toBe('2026-08-21T13:00');
  });

  /**
   * Two deadlines, eleven hours apart, and the order between them is the whole
   * point of having two: Self-Funded stays open after the funded categories
   * shut. Reversed, the countdown's fallthrough would skip Self-Funded entirely
   * and the site would declare itself closed while a category was still taking
   * applications.
   */
  it('closes the funded categories before Self-Funded', () => {
    expect(selfFundedDeadlineDate).toBeInstanceOf(Date);
    expect(localMinute(selfFundedDeadlineDate!)).toBe(expected(camp.selfFundedDeadline!));
    expect(deadlineDate!.getTime()).toBeLessThan(selfFundedDeadlineDate!.getTime());
    expect(selfFundedDeadlineMs).toBe(selfFundedDeadlineDate!.getTime());
  });

  /**
   * A deadline that names an hour has to be *displayed* with that hour.
   *
   * This is the half of the change that no type or config assertion covers.
   * `campLongDate` renders "21 August 2026" — perfectly true, and read by every
   * applicant as "any time on the 21st". The countdown band therefore formats
   * through `campLongDateTime`, and this is what stops someone reverting it to
   * the shorter, prettier, wrong one.
   */
  it('is displayed with its time on the countdown band', () => {
    for (const locale of ['en', 'uz', 'ru'] as const) {
      expect(campLongDateTime(locale, deadlineDate!), locale).toContain('13:00');
      expect(campLongDateTime(locale, selfFundedDeadlineDate!), locale).toContain('23:59');
    }
    const src = readFileSync('src/app/[locale]/page.tsx', 'utf8');
    expect(src).toMatch(/campLongDateTime\(locale, deadlineDate\)/);
    expect(src).toMatch(/campLongDateTime\(locale, selfFundedDeadlineDate\)/);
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

  /**
   * No client component may name a month, a weekday, or a relative time.
   *
   * Chrome registers `uz` as a supported Intl locale and then backs it with root
   * data. `Intl.DateTimeFormat('uz', {month:'long'})` returns "M08"; Node, which
   * ships full ICU, returns "avgust". So the server rendered "28 – 31-avgust,
   * 2026" into the HTML, hydration re-ran the same code in the browser, and the
   * countdown — the loudest line on the landing page, in the language most of
   * our applicants read — turned into "2026 M08 28–31". Nothing errored. The
   * bytes on the wire were correct the entire time, which is exactly why it
   * survived a live check of the served HTML and was only caught in a screenshot.
   *
   * The rule is therefore about *where* dates are formatted, not whether the
   * output looks right: format on the server and pass strings down, or write the
   * wording into the message catalogue, which we control in all three languages.
   * Uzbek is the locale that exposes this, but the same gap can open in any
   * locale on any browser, and it is invisible in EN and RU while it does.
   */
  it('is never formatted by a browser, in any client component', () => {
    const files = readdirSync('src/components', { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.tsx'))
      .map((f) => `src/components/${f}`.replaceAll('\\', '/'));
    expect(files.length).toBeGreaterThan(10);

    // Everything that reaches ICU's locale-dependent calendar data. Number and
    // currency formatting is deliberately absent: digits and grouping are
    // present in root, so they degrade to something correct rather than to "M08".
    const banned =
      /Intl\.(DateTimeFormat|RelativeTimeFormat)|toLocaleDateString|toLocaleTimeString|\.relativeTime\s*\(|\.dateTime(Range)?\s*\(|campDateRange|campLongDate/;

    // Comments are stripped first, or this test fails on the comments that
    // explain it — every one of them has to name the API it is warning about.
    const code = (src: string) =>
      src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

    const offenders = files.filter((file) => {
      const src = readFileSync(file, 'utf8');
      return /^['"]use client['"]/m.test(src) && banned.test(code(src));
    });
    expect(offenders).toEqual([]);
  });

  /**
   * The deadline only means something relative to the camp. A deadline that
   * lands after the first day is not a typo anyone spots by reading the config —
   * it looks like two perfectly ordinary dates — but it puts the countdown on
   * the page telling people they still have time to apply to something that has
   * already started.
   */
  it('closes before the camp opens', () => {
    expect(campStartDate).toBeInstanceOf(Date);
    expect(deadlineDate!.getTime()).toBeLessThan(campStartDate!.getTime());
  });
});

describe('the camp dates', () => {
  it('span exactly the advertised number of days, inclusive', () => {
    // "Four days" is in the headline, the H1, the meta title and the About
    // stats. If the dates ever move to a range that is not four days long, the
    // site contradicts itself in five places at once and this is the only thing
    // that would notice.
    const days = Math.round(
      (campEndDate!.getTime() - campStartDate!.getTime()) / 86_400_000,
    ) + 1;
    expect(days).toBe(camp.durationDays);
  });

  it('render as one range in all three locales, with no ISO string leaking', () => {
    for (const locale of ['en', 'uz', 'ru'] as const) {
      const range = campDateRange(locale)!;

      expect(range, `${locale} produced nothing`).toBeTruthy();
      // The failure this guards is a formatter falling back to toString(): the
      // hero strip would read "Fri Aug 28 2026 23:59:59 GMT+0500".
      expect(range).not.toMatch(/\d{4}-\d{2}-\d{2}|GMT|T\d{2}:/);
      // Both ends present, and the month named rather than numbered — a range
      // that lost one end still looks perfectly plausible until you read it.
      expect(range).toContain('28');
      expect(range).toContain('31');
      expect(range).toContain('2026');
      expect(range).toMatch(/\p{L}{3,}/u);
    }
  });

  /**
   * English formats through `en-GB`, so the day leads. Plain `en` is US-ordered
   * and would put "August" first — the only date on the site that disagreed
   * with the Uzbek and Russian beside it, and with how the organisers wrote it.
   */
  it('lead with the day in English, not the month', () => {
    const range = campDateRange('en')!;
    expect(range.indexOf('28')).toBeLessThan(range.indexOf('August'));
    // ICU sets thin spaces (U+2009) around the en dash, so compare on a
    // whitespace-normalised copy. Asserting the literal string here matches the
    // typography of whichever ICU build ran the test, not the ordering this is
    // actually about.
    expect(range.replace(/\s+/gu, ' ')).toBe('28 – 31 August 2026');
  });

  /**
   * The deadline and the camp dates sit three lines apart in the same band, so
   * they have to agree about what a date looks like. They did not: the deadline
   * went through next-intl's `en` formatter and printed "August 22, 2026"
   * directly above "28 – 31 August 2026".
   */
  it('share one date format with the application deadline', () => {
    for (const locale of ['en', 'uz', 'ru'] as const) {
      const deadline = campLongDate(locale, deadlineDate!);
      const range = campDateRange(locale)!;
      // Whatever order the locale puts things in, both strings must agree on
      // whether the day or the month comes first.
      const dayLeadsIn = (s: string, day: string) =>
        s.search(/\d/) === s.indexOf(day) && s.indexOf(day) < s.search(/\p{L}{3,}/u);
      expect(dayLeadsIn(deadline, '21'), `${locale}: ${deadline}`).toBe(
        dayLeadsIn(range, '28'),
      );
    }
    expect(campLongDate('en', deadlineDate!).replace(/\s+/gu, ' ')).toBe('21 August 2026');
  });

  /**
   * A URL is not a locale, and for a while the front page assumed it was.
   *
   * The middleware matcher excludes any path containing a dot, so `/.env` and
   * `/config.json` never reach next-intl — they match `/[locale]` directly and
   * render the home page with that literal string as the locale. `Intl` throws
   * a RangeError on it, and since a layout's `notFound()` does not stop the
   * page beside it from rendering, the busiest page on the site answered 500
   * instead of 404 to every scanner that asked for a dotfile.
   */
  it('do not fail a request because a URL was not a locale', () => {
    for (const junk of ['config.json', '.env', 'index.php', 'a.b', '', 'en_US']) {
      expect(() => campDateRange(junk), junk).not.toThrow();
      expect(() => campLongDate(junk, deadlineDate!), junk).not.toThrow();
    }
    // Falls back to the site's own English rather than to whatever the host's
    // default locale happens to be.
    expect(campDateRange('config.json')).toBe(campDateRange('en'));
  });

  /**
   * The floor above keeps a bad locale from throwing; this is the actual fix.
   * The page has to refuse a locale it was not built for, the way every other
   * route already does — those return 404 only because they happen not to
   * format a date.
   */
  it('are only rendered for a locale the site was built for', () => {
    const src = readFileSync('src/app/[locale]/page.tsx', 'utf8');
    expect(src).toMatch(/hasLocale\(routing\.locales, locale\)/);
    expect(src).toMatch(/notFound\(\)/);
  });

  /**
   * The camp start is the reference date for `ageFromDob`, so an applicant who
   * turns 15 between today and the camp is eligible for it. That is the correct
   * reading of "aged 15–25" — you have to be 15 *at the camp*, not on the day
   * the form happened to open — and it silently switched on the moment the
   * dates stopped being null. Worth pinning so nobody "fixes" it back to today.
   */
  it('are what an applicant’s age is measured against', () => {
    const src = readFileSync('src/forms/shared.ts', 'utf8');
    expect(src).toMatch(/camp\.startDate/);

    // Turns 15 four days after the deadline but two days before the camp.
    expect(ageFromDob('2011-08-26')).toBe(15);
    // Turns 15 the day after the camp ends — still 14 for our purposes.
    expect(ageFromDob('2011-09-01')).toBe(14);
  });

  /**
   * The date picker's bounds and the zod schema are two independent statements
   * of the same rule, and only one of them produces an error message. Where
   * they disagree the applicant gets a greyed-out date with no explanation, or
   * a rejection for a date the picker just offered them.
   *
   * Both edges get checked from both sides, because the interesting failures
   * are exactly one day wide and a bound that is too *tight* looks fine in
   * every screenshot — it just quietly turns eligible people away.
   */
  it('bound the date picker to exactly what the schema will accept', () => {
    const { min, max } = dobBounds();
    expect(min).toBeDefined();
    expect(max).toBeDefined();

    const dayBefore = (iso: string) => {
      const d = new Date(`${iso}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 1);
      return d.toISOString().slice(0, 10);
    };
    const dayAfter = (iso: string) => {
      const d = new Date(`${iso}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + 1);
      return d.toISOString().slice(0, 10);
    };

    // Oldest offered is eligible; one day older is not.
    expect(ageFromDob(min!)).toBe(camp.ageMax);
    expect(ageFromDob(dayBefore(min!))).toBe(camp.ageMax + 1);

    // Youngest offered is eligible; one day younger is not.
    expect(ageFromDob(max!)).toBe(camp.ageMin);
    expect(ageFromDob(dayAfter(max!))).toBe(camp.ageMin - 1);
  });
});
