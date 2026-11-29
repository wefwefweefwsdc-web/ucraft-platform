import 'server-only';
import { gfDeadlineMs } from '@/config/grantfest';
import { tashkentDateTime } from '@/lib/grantfest/csv';
import { currentInvite, displayStatus } from '@/lib/grantfest/status';
import type { ClickTxn, Registrant } from '@/lib/grantfest/types';
import type { AdminCounts, AdminRow, InviteState } from './types';

/**
 * The admin page's data, built on the server from the store's records.
 *
 * This is the boundary that keeps credentials out of the browser: a Registrant
 * carries its access token and its invite links, and nothing from here on
 * does. Each field is copied across by name, never spread.
 */

const UZS = new Intl.NumberFormat('en-US');

export const formatUzs = (amount: number) => `${UZS.format(amount)} UZS`;

function inviteState(r: Registrant, nowMs: number): InviteState {
  if (r.invites.length === 0) return { kind: 'none' };
  const current = currentInvite(r, nowMs);
  if (current) return { kind: 'active', until: tashkentDateTime(current.expiresAt) };
  const last = r.invites[r.invites.length - 1];
  if (last.usedAt) return { kind: 'used' };
  if (last.revokedAt) return { kind: 'revoked' };
  return { kind: 'expired' };
}

function toRow(r: Registrant, txns: readonly ClickTxn[], nowMs: number): AdminRow {
  return {
    id: r.id,
    fullName: r.fullName,
    telegram: r.telegram,
    age: r.age,
    status: displayStatus(r, txns, nowMs),
    amount: formatUzs(r.amount),
    paidAt: r.paidAt ? tashkentDateTime(r.paidAt) : null,
    createdAt: tashkentDateTime(r.createdAt),
    botLinked: typeof r.tgUserId === 'number',
    joined: Boolean(r.joinedAt),
    invite: inviteState(r, nowMs),
    test: Boolean(r.test),
    allowLate: Boolean(r.allowLate),
    paidLate: Boolean(r.paidAt && Date.parse(r.paidAt) > gfDeadlineMs),
  };
}

/** Rows newest first, and the private counts. */
export function adminView(
  registrants: readonly Registrant[],
  txnsFor: (registrantId: string) => readonly ClickTxn[],
  nowMs: number,
): { rows: AdminRow[]; counts: AdminCounts } {
  const counts: AdminCounts = {
    total: 0,
    paid: 0,
    pending: 0,
    unpaidOrFailed: 0,
    test: 0,
    revenue: '',
    botLinked: 0,
    joined: 0,
  };
  let revenue = 0;

  const entries = registrants.map((r) => ({ r, row: toRow(r, txnsFor(r.id), nowMs) }));
  for (const { r, row } of entries) {
    if (row.test) {
      counts.test++;
      continue;
    }
    counts.total++;
    if (row.status === 'paid') {
      counts.paid++;
      revenue += r.amount;
    } else if (row.status === 'pending') {
      counts.pending++;
    } else {
      counts.unpaidOrFailed++;
    }
    if (row.botLinked) counts.botLinked++;
    if (row.joined) counts.joined++;
  }
  counts.revenue = formatUzs(revenue);

  // ISO-8601 UTC strings sort as the instants they name.
  entries.sort((a, b) => (a.r.createdAt < b.r.createdAt ? 1 : a.r.createdAt > b.r.createdAt ? -1 : 0));
  return { rows: entries.map((e) => e.row), counts };
}
