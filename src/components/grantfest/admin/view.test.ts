import { describe, expect, it } from 'vitest';
import { gfDeadlineMs } from '@/config/grantfest';
import type { ClickTxn, Invite, Registrant } from '@/lib/grantfest/types';
import type { AdminRow } from './types';
import { adminView, formatUzs } from './view';

/** A day after the deadline, so every status and invite state can exist at once. */
const NOW = Date.parse('2026-10-18T03:00:00.000Z');

let seq = 0;
function reg(id: string, over: Partial<Registrant> = {}): Registrant {
  seq += 1;
  const createdAt = new Date(Date.parse('2026-10-10T05:00:00.000Z') + seq * 3_600_000).toISOString();
  return {
    id,
    token: `Tok${id}abcdefghijkl`,
    fullName: `Person ${id}`,
    telegram: `user${id}`,
    age: 18,
    locale: 'uz',
    createdAt,
    updatedAt: createdAt,
    amount: 49_000,
    status: 'unpaid',
    invites: [],
    ...over,
  };
}

const paid = (paidAt = '2026-10-12T05:00:00.000Z') => ({ status: 'paid' as const, paidAt, paidTxn: '7000001' });

function invite(n: number, over: Partial<Invite> = {}): Invite {
  return {
    link: `https://t.me/+Invite${n}xxxxxxxx`,
    name: `GF ${n}`,
    createdAt: '2026-10-12T05:00:00.000Z',
    expiresAt: '2026-10-15T05:00:00.000Z',
    ...over,
  };
}

function txn(registrantId: string, over: Partial<ClickTxn>): ClickTxn {
  return {
    clickTransId: `${registrantId}9`,
    clickPaydocId: `${registrantId}8`,
    registrantId,
    prepareId: 100_000 + Number(registrantId.slice(0, 2)),
    amount: '49000',
    status: 'prepared',
    signTime: '2026-10-18 07:50:00',
    preparedAt: new Date(NOW - 10 * 60_000).toISOString(),
    ...over,
  };
}

const all = [
  reg('1000001', {
    ...paid(),
    tgUserId: 101,
    joinedAt: '2026-10-12T05:10:00.000Z',
    invites: [invite(1, { usedAt: '2026-10-12T05:10:00.000Z', usedBy: 101 })],
  }),
  reg('2000002', {
    // 00:10 on the 18th in Tashkent: after the deadline, inside the grace.
    ...paid('2026-10-17T19:10:00.000Z'),
    invites: [invite(2, { createdAt: '2026-10-17T19:10:01.000Z', expiresAt: '2026-10-20T19:10:01.000Z' })],
  }),
  reg('3000003'),
  reg('4000004'),
  reg('5000005'),
  reg('6000006', {
    ...paid(),
    invites: [invite(3, { revokedAt: '2026-10-12T06:00:00.000Z' }), invite(4)],
  }),
  reg('7000007', { ...paid(), invites: [invite(5), invite(6, { revokedAt: '2026-10-13T06:00:00.000Z' })] }),
  reg('8000008', {
    ...paid(),
    amount: 1_000,
    test: true,
    tgUserId: 108,
    joinedAt: '2026-10-12T06:00:00.000Z',
  }),
];

const txns = new Map<string, ClickTxn[]>([
  ['3000003', [txn('3000003', {})]],
  ['4000004', [txn('4000004', { status: 'cancelled', cancelledAt: new Date(NOW - 9 * 60_000).toISOString() })]],
]);

const view = adminView(all, (id) => txns.get(id) ?? [], NOW);
const row = (id: string) => view.rows.find((r) => r.id === id)!;

describe('adminView: counts', () => {
  it('leaves test registrations out of every figure but their own', () => {
    expect(view.counts).toEqual({
      total: 7,
      paid: 4,
      pending: 1,
      unpaidOrFailed: 2,
      test: 1,
      revenue: '196,000 UZS',
      botLinked: 1,
      joined: 1,
    });
  });

  it('is all zeros before anyone registers', () => {
    expect(adminView([], () => [], NOW).counts).toEqual({
      total: 0,
      paid: 0,
      pending: 0,
      unpaidOrFailed: 0,
      test: 0,
      revenue: '0 UZS',
      botLinked: 0,
      joined: 0,
    });
  });
});

describe('adminView: rows', () => {
  it('lists every registration, newest first, test ones included', () => {
    expect(view.rows.map((r) => r.id)).toEqual([
      '8000008',
      '7000007',
      '6000006',
      '5000005',
      '4000004',
      '3000003',
      '2000002',
      '1000001',
    ]);
  });

  it('turns a registration into display values only', () => {
    expect(row('1000001')).toEqual({
      id: '1000001',
      fullName: 'Person 1000001',
      telegram: 'user1000001',
      age: 18,
      status: 'paid',
      amount: '49,000 UZS',
      paidAt: '2026-10-12 10:00',
      createdAt: '2026-10-10 11:00',
      botLinked: true,
      joined: true,
      invite: { kind: 'used' },
      test: false,
      allowLate: false,
      paidLate: false,
    } satisfies AdminRow);
  });

  it('shows each status as the status page would', () => {
    expect(['3000003', '4000004', '5000005'].map((id) => row(id).status)).toEqual(['pending', 'failed', 'unpaid']);
    expect(row('5000005').paidAt).toBeNull();
  });

  it('names the state of the newest invite', () => {
    expect(row('2000002').invite).toEqual({ kind: 'active', until: '2026-10-21 00:10' });
    expect(row('5000005').invite).toEqual({ kind: 'none' });
    expect(row('6000006').invite).toEqual({ kind: 'expired' });
    expect(row('7000007').invite).toEqual({ kind: 'revoked' });
  });

  it('flags a payment Click completed after the deadline', () => {
    expect(row('2000002').paidLate).toBe(true);
    expect(Date.parse(all[1].paidAt!)).toBeGreaterThan(gfDeadlineMs);
    expect(row('1000001').paidLate).toBe(false);
  });

  it('marks a test registration and shows its own amount', () => {
    expect(row('8000008')).toMatchObject({ test: true, amount: '1,000 UZS', status: 'paid' });
  });

  it('never hands a token or an invite link to the browser', () => {
    const sent = JSON.stringify(view);
    for (const r of all) expect(sent).not.toContain(r.token);
    expect(sent).not.toContain('t.me');
    expect(sent).not.toContain('Invite');
    for (const r of view.rows) {
      expect(Object.keys(r).sort()).toEqual(
        [
          'age',
          'allowLate',
          'amount',
          'botLinked',
          'createdAt',
          'fullName',
          'id',
          'invite',
          'joined',
          'paidAt',
          'paidLate',
          'status',
          'telegram',
          'test',
        ].sort(),
      );
    }
  });
});

describe('formatUzs', () => {
  it('groups digits with commas', () => {
    expect(formatUzs(49_000)).toBe('49,000 UZS');
    expect(formatUzs(1_225_000)).toBe('1,225,000 UZS');
    expect(formatUzs(0)).toBe('0 UZS');
  });
});
