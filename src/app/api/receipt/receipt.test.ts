import { vi } from 'vitest';

// Pinned open. Everything below documents how these endpoints answer while
// applications are being accepted, and none of it stops being true because the
// switch in camp.ts is currently off. The closed path has its own suite —
// src/app/api/closed.test.ts — which pins the same module the other way.
vi.mock('@/config/camp', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/config/camp')>()),
  registrationClosed: false,
}));

import { beforeEach, describe, expect, it } from 'vitest';
import { POST } from './route';
import { isReceiptRef } from '@/lib/receipt';
import { pendingReceiptCount, resetPendingReceipts } from '@/lib/pending';

/**
 * The 13 August 2026 incident, held down by tests.
 *
 * Three applicants paid the fee, uploaded a receipt the operators received in
 * full, and never appeared in the sheet. The reference that unlocks the rest of
 * the form was minted on the server and existed nowhere except the body of a
 * reply their connection did not survive. The operators had the bank documents;
 * the applicants had a form that would never let them past the payment step;
 * nothing in any log said so.
 *
 * Two rules came out of it, and both are checked here: the handset brings its
 * own reference and this endpoint echoes it, and a delivered receipt is
 * remembered so that an application which never follows can be chased.
 */

let ipCounter = 0;

function post(fields: Record<string, string>, file?: File) {
  ipCounter += 1;
  const body = new FormData();
  body.append('file', file ?? new File(['receipt bytes'], 'payme.png', { type: 'image/png' }));
  for (const [key, value] of Object.entries(fields)) body.append(key, value);

  return POST(
    new Request('https://ucraft.uz/api/receipt', {
      method: 'POST',
      headers: { 'x-forwarded-for': `198.51.100.${ipCounter % 250}` },
      body,
    }),
  );
}

describe('/api/receipt keeps the reference the handset already holds', () => {
  beforeEach(() => {
    resetPendingReceipts();
  });

  it('echoes a well-formed reference instead of minting a new one', async () => {
    const response = await post({ receiptRef: 'RCP-8T3V', paymentId: 'UCF-4K7M2Q' });
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.receiptRef).toBe('RCP-8T3V');
  });

  it('accepts a lowercase reference and canonicalises it', async () => {
    const response = await post({ receiptRef: 'rcp-8t3v' });

    expect((await response.json()).receiptRef).toBe('RCP-8T3V');
  });

  /**
   * A tab that was already open when this deploys posts no reference at all.
   * Those applicants are mid-application and must not be broken by the fix for
   * the incident they were nearly part of.
   */
  it('mints one when the upload does not carry a reference', async () => {
    const body = await (await post({ paymentId: 'UCF-4K7M2Q' })).json();

    expect(isReceiptRef(body.receiptRef)).toBe(true);
  });

  /**
   * This string is printed into the operators' chat and later matched against a
   * sheet column. Anything that is not `RCP-XXXX` gets replaced rather than
   * echoed, whatever the client thought it was sending.
   */
  it('refuses to echo a reference that is not shaped like one', async () => {
    for (const junk of ['', 'hello', 'RCP-8T3V; DROP', '=HYPERLINK("x","y")', 'RCP-8T3V4444']) {
      const body = await (await post({ receiptRef: junk })).json();
      expect(body.receiptRef).not.toBe(junk);
      expect(isReceiptRef(body.receiptRef)).toBe(true);
    }
  });

  it('rejects a file type no operator can open', async () => {
    const response = await post(
      { receiptRef: 'RCP-8T3V' },
      new File(['MZ'], 'receipt.exe', { type: 'application/x-msdownload' }),
    );

    expect(response.status).toBe(415);
  });

  it('rejects an empty file rather than relaying a blank document', async () => {
    const response = await post(
      { receiptRef: 'RCP-8T3V' },
      new File([], 'empty.png', { type: 'image/png' }),
    );

    expect(response.status).toBe(400);
  });

  /**
   * With no bot configured — which is the case under test and in local
   * development — nothing was actually delivered, so nothing is owed a chase.
   * Arming here would page the operators about receipts that never existed.
   */
  it('arms nothing when there is no chat to deliver to', async () => {
    await post({ receiptRef: 'RCP-8T3V' });

    expect(pendingReceiptCount()).toBe(0);
  });
});
