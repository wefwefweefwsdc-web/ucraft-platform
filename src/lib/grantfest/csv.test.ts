import { describe, expect, it } from 'vitest';
import { csvCell, EXPORT_COLUMNS, registrationsCsv, tashkentDate, tashkentDateTime, toCsv } from './csv';
import type { ClickTxn, Registrant } from './types';

describe('csvCell: RFC 4180 quoting', () => {
  it('leaves plain text and numbers as they are', () => {
    expect(csvCell('Aziza Karimova')).toBe('Aziza Karimova');
    expect(csvCell("O'Neil")).toBe("O'Neil");
    expect(csvCell('Jean-Luc Picard')).toBe('Jean-Luc Picard');
    expect(csvCell(49_000)).toBe('49000');
    expect(csvCell('')).toBe('');
  });

  it('writes nothing for a missing value or a number that is not finite', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(Number.NaN)).toBe('');
    expect(csvCell(Number.POSITIVE_INFINITY)).toBe('');
  });

  it('quotes a comma, a double quote, CR or LF, doubling the quotes inside', () => {
    expect(csvCell('Karimova, Aziza')).toBe('"Karimova, Aziza"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line one\nline two')).toBe('"line one\nline two"');
    expect(csvCell('a\r\nb')).toBe('"a\r\nb"');
  });

  it('ends every record, the last included, with CRLF', () => {
    expect(toCsv([['a', 'b'], ['c', 'd']])).toBe('a,b\r\nc,d\r\n');
    expect(toCsv([['x, y', 1, null]])).toBe('"x, y",1,\r\n');
    expect(toCsv([])).toBe('');
  });
});

describe('csvCell: formula injection', () => {
  it.each([
    ['=1+1', "'=1+1"],
    ['+998901234567', "'+998901234567"],
    ['-2+3', "'-2+3"],
    ['@SUM(A1:A9)', "'@SUM(A1:A9)"],
    ['\t=1+1', "'\t=1+1"],
  ])('turns %j into text', (input, expected) => {
    expect(csvCell(input)).toBe(expected);
  });

  it('escapes first and quotes second, so the apostrophe ends up inside the quotes', () => {
    expect(csvCell('=HYPERLINK("https://evil.example","x")')).toBe(`"'=HYPERLINK(""https://evil.example"",""x"")"`);
    expect(csvCell('\r=1+1')).toBe(`"'\r=1+1"`);
    expect(csvCell('=A1,B1')).toBe(`"'=A1,B1"`);
  });

  it('leaves a sign that is not the first character alone', () => {
    expect(csvCell('a=b')).toBe('a=b');
    expect(csvCell('Anna-Maria Lee')).toBe('Anna-Maria Lee');
    expect(csvCell('x@y')).toBe('x@y');
  });

  it('never escapes our own numbers', () => {
    expect(csvCell(-5)).toBe('-5');
  });
});

describe('Tashkent time', () => {
  it('formats in UTC+5 on a 24-hour clock', () => {
    expect(tashkentDateTime('2026-10-17T18:59:59.000Z')).toBe('2026-10-17 23:59');
    expect(tashkentDateTime('2026-10-12T08:05:00.000Z')).toBe('2026-10-12 13:05');
    expect(tashkentDateTime(Date.parse('2026-10-12T08:05:00.000Z'))).toBe('2026-10-12 13:05');
  });

  it('writes midnight as 00, not 24, and moves the date across it', () => {
    expect(tashkentDateTime('2026-10-09T19:00:00.000Z')).toBe('2026-10-10 00:00');
    expect(tashkentDate('2026-10-17T19:30:00.000Z')).toBe('2026-10-18');
  });

  it('returns an empty string for a missing or unreadable time', () => {
    expect(tashkentDateTime(undefined)).toBe('');
    expect(tashkentDateTime(null)).toBe('');
    expect(tashkentDateTime('')).toBe('');
    expect(tashkentDateTime('not a date')).toBe('');
    expect(tashkentDateTime(Number.NaN)).toBe('');
    expect(tashkentDate('not a date')).toBe('');
  });
});

describe('registrationsCsv', () => {
  const NOW = Date.parse('2026-10-12T10:00:00.000Z');
  const TOKENS = ['Tok1234567abcdefghijklm', 'Tok2345678abcdefghijklm', 'Tok3456789abcdefghijklm'];
  const LINK = 'https://t.me/+AbCdEfGhIjKlMnOp';

  const base = (over: Partial<Registrant> & Pick<Registrant, 'id' | 'token'>): Registrant => ({
    fullName: 'Test Person',
    telegram: 'tester',
    age: 20,
    locale: 'en',
    createdAt: '2026-10-10T04:15:00.000Z',
    updatedAt: '2026-10-10T04:15:00.000Z',
    amount: 49_000,
    status: 'unpaid',
    invites: [],
    ...over,
  });

  const paid = base({
    id: '1234567',
    token: TOKENS[0],
    fullName: 'Aziza Karimova',
    telegram: 'aziza_k',
    age: 17,
    locale: 'uz',
    status: 'paid',
    paidAt: '2026-10-10T04:20:00.000Z',
    paidTxn: '9876543210',
    tgUserId: 555_000_111,
    joinedAt: '2026-10-10T04:25:00.000Z',
    invites: [
      {
        link: LINK,
        name: 'GF #1234567',
        createdAt: '2026-10-10T04:20:05.000Z',
        expiresAt: '2026-10-13T04:20:05.000Z',
        usedAt: '2026-10-10T04:25:00.000Z',
        usedBy: 555_000_111,
      },
    ],
  });
  const testPending = base({
    id: '2345678',
    token: TOKENS[1],
    telegram: 'tester_1',
    createdAt: '2026-10-11T19:30:00.000Z',
    amount: 1_000,
    test: true,
  });
  const hostile = base({
    id: '3456789',
    token: TOKENS[2],
    fullName: '=HYPERLINK("https://evil.example","x")',
    telegram: 'evil_one',
    age: 30,
    locale: 'ru',
    createdAt: '2026-10-12T05:00:00.000Z',
    allowLate: true,
  });

  const txn = (registrantId: string, prepareId: number, over: Partial<ClickTxn>): ClickTxn => ({
    clickTransId: `${prepareId}0`,
    clickPaydocId: `${prepareId}1`,
    registrantId,
    prepareId,
    amount: '49000',
    status: 'prepared',
    signTime: '2026-10-12 14:55:00',
    preparedAt: '2026-10-12T09:55:00.000Z',
    ...over,
  });
  const txns = new Map<string, ClickTxn[]>([
    [testPending.id, [txn(testPending.id, 100_001, { amount: '1000' })]],
    [hostile.id, [txn(hostile.id, 100_002, { status: 'cancelled', cancelledAt: '2026-10-12T09:56:00.000Z' })]],
  ]);
  const txnsFor = (id: string) => txns.get(id) ?? [];

  const csv = registrationsCsv([paid, testPending, hostile], txnsFor, NOW);

  it('writes the documented header, then one row per registration in the order given', () => {
    expect(csv.split('\r\n')).toEqual([
      EXPORT_COLUMNS.join(','),
      '1234567,Aziza Karimova,aziza_k,17,paid,49000,2026-10-10 09:20,9876543210,2026-10-10 09:15,uz,yes,2026-10-10 09:25,no,no',
      '2345678,Test Person,tester_1,20,pending,1000,,,2026-10-12 00:30,en,no,,yes,no',
      `3456789,"'=HYPERLINK(""https://evil.example"",""x"")",evil_one,30,failed,49000,,,2026-10-12 10:00,ru,no,,no,yes`,
      '',
    ]);
  });

  it('never carries an access token or an invite link', () => {
    for (const token of TOKENS) expect(csv).not.toContain(token);
    expect(csv).not.toContain(LINK);
    expect(csv).not.toContain('t.me');
    expect(csv).not.toContain('/grantfest/status/');
  });

  it('is only the header when there is nobody yet', () => {
    expect(registrationsCsv([], txnsFor, NOW)).toBe(`${EXPORT_COLUMNS.join(',')}\r\n`);
  });
});
