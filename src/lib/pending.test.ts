import { beforeEach, describe, expect, it } from 'vitest';
import {
  armPendingReceipt,
  pendingReceiptCount,
  resetPendingReceipts,
  settlePendingReceipt,
  sweepPendingReceipts,
} from './pending';

/**
 * The alarm that should have gone off on 13 August 2026 and did not.
 *
 * Three people paid, uploaded, and stopped. Nobody was told. It surfaced only
 * because an operator scrolled their own chat two days later and noticed
 * references with no application under them. These tests are the difference
 * between finding that out in twenty minutes and finding it out never.
 */

const MINUTE = 60 * 1000;

function entry(ref: string) {
  return {
    ref,
    paymentId: 'UCF-AXJP89',
    fullName: 'Laylo Karimova',
    phone: '+998901234567',
    category: 'Fully Funded',
    locale: 'en',
  };
}

describe('the paid-but-not-submitted ledger', () => {
  beforeEach(() => {
    resetPendingReceipts();
  });

  it('forgets a receipt as soon as its application arrives', () => {
    armPendingReceipt(entry('RCP-JKFK'));
    expect(pendingReceiptCount()).toBe(1);

    expect(settlePendingReceipt('RCP-JKFK')).toBe('settled');
    expect(pendingReceiptCount()).toBe(0);
  });

  /**
   * The client now fails open when it cannot confirm an upload, so an
   * application can quote a reference this process never saw. That is not an
   * error — it is the signal that the document has to be asked for.
   */
  it('reports a reference it never armed as unknown', () => {
    expect(settlePendingReceipt('RCP-ZZ99')).toBe('unknown');
  });

  it('matches a reference whatever case the sheet or the client used', () => {
    armPendingReceipt(entry('RCP-JKFK'));

    expect(settlePendingReceipt(' rcp-jkfk ')).toBe('settled');
  });

  /** Within the grace period somebody is simply still reading the Review step. */
  it('leaves a fresh receipt alone', async () => {
    armPendingReceipt(entry('RCP-JKFK'));

    const stuck = await sweepPendingReceipts(Date.now() + 5 * MINUTE);

    expect(stuck).toHaveLength(0);
  });

  it('reports one that has been waiting past the grace period', async () => {
    armPendingReceipt(entry('RCP-JKFK'));

    const stuck = await sweepPendingReceipts(Date.now() + 25 * MINUTE);

    expect(stuck).toHaveLength(1);
    expect(stuck[0]!.ref).toBe('RCP-JKFK');
    expect(stuck[0]!.phone).toBe('+998901234567');
  });

  /**
   * The sweep runs every five minutes and the entry stays until it ages out, so
   * without this the operators would get the same person twelve times an hour
   * and stop reading any of them.
   */
  it('reports each person once', async () => {
    armPendingReceipt(entry('RCP-JKFK'));

    const first = await sweepPendingReceipts(Date.now() + 25 * MINUTE);
    const second = await sweepPendingReceipts(Date.now() + 30 * MINUTE);

    expect(first).toHaveLength(1);
    expect(second).toHaveLength(0);
  });

  it('drops an entry once it is too old to be worth chasing', async () => {
    armPendingReceipt(entry('RCP-JKFK'));

    await sweepPendingReceipts(Date.now() + 90 * MINUTE);

    expect(pendingReceiptCount()).toBe(0);
  });

  /** A settled receipt must never resurface as an alert. */
  it('never reports somebody who submitted', async () => {
    armPendingReceipt(entry('RCP-JKFK'));
    settlePendingReceipt('RCP-JKFK');

    expect(await sweepPendingReceipts(Date.now() + 25 * MINUTE)).toHaveLength(0);
  });
});
