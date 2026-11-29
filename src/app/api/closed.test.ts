import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The switch, held down at the two places it has to hold.
 *
 * Closing registration in the UI closes it for people who load a page after we
 * close it. It does nothing about the tabs that were already open, and on this
 * site those are not a rounding error: the Fully Funded form is a forty-five
 * minute job, applicants leave it open overnight, and the draft autosave is
 * designed to encourage exactly that. Every one of those tabs is holding a
 * fully armed submit button pointed at `/api/apply`.
 *
 * So the only close that means anything is the one on the server, and it has to
 * happen before the endpoint has looked at the body — ahead of the honeypot,
 * ahead of the rate limiter, ahead of any parse that could throw and take a
 * different exit. These tests assert the status and, more importantly, that
 * nothing downstream ran: no sheet append, no Telegram message, no pending
 * receipt remembered. A 410 that still wrote a row would be worse than an open
 * form, because the row would look like an accepted application to whoever
 * reads the sheet.
 *
 * `/api/receipt` is included because it is the only unauthenticated endpoint on
 * this site that accepts a file, its sole legitimate caller is the payment step
 * of a form that can no longer be submitted, and an upload that succeeded there
 * would take a bank document off a sixteen-year-old's phone in exchange for
 * nothing.
 *
 * The mock is the point of the file: `registrationClosed` is a module-level
 * constant, so the open-state suites next door pin it false and this one pins
 * it true. When the camp reopens and camp.ts flips back, this suite keeps
 * testing the gate rather than quietly testing nothing.
 */
vi.mock('@/config/camp', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/config/camp')>()),
  registrationClosed: true,
}));

const appendRow = vi.fn(async () => 'ok' as const);
const sendTelegram = vi.fn(async () => true);

vi.mock('@/lib/sheets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/sheets')>()),
  appendRow: (...args: unknown[]) => appendRow(...(args as [])),
}));

vi.mock('@/lib/telegram', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/telegram')>()),
  sendTelegram: (...args: unknown[]) => sendTelegram(...(args as [])),
}));

import { POST as applyPOST } from './apply/route';
import { POST as receiptPOST } from './receipt/route';
import { pendingReceiptCount, resetPendingReceipts } from '@/lib/pending';

let ipCounter = 0;

/** A fresh IP per request, so a 429 can never be mistaken for the gate. */
function nextIp() {
  ipCounter += 1;
  return `203.0.113.${ipCounter % 250}`;
}

beforeEach(() => {
  resetPendingReceipts();
  appendRow.mockClear();
  sendTelegram.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('registration closed shuts both endpoints', () => {
  it('answers 410 to a complete application', async () => {
    const response = await applyPOST(
      new Request('https://ucraft.uz/api/apply', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp() },
        body: JSON.stringify({ slug: 'fully-funded', locale: 'en', values: { fullName: 'A B' } }),
      }),
    );

    expect(response.status).toBe(410);
    await expect(response.json()).resolves.toMatchObject({ error: 'closed' });
  });

  it('writes nothing to either sink', async () => {
    await applyPOST(
      new Request('https://ucraft.uz/api/apply', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp() },
        body: JSON.stringify({ slug: 'self-funded', locale: 'uz', values: { fullName: 'A B' } }),
      }),
    );

    expect(appendRow).not.toHaveBeenCalled();
    expect(sendTelegram).not.toHaveBeenCalled();
  });

  it('answers before the body is read, so a malformed payload still gets the gate', async () => {
    // Not a formality. If the close lived after the parse, a tab posting
    // anything the server could not read would take the 400 exit instead and be
    // told its answers were wrong — which is the one message guaranteed to make
    // someone edit three good essays until they give up.
    const response = await applyPOST(
      new Request('https://ucraft.uz/api/apply', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp() },
        body: 'not json at all',
      }),
    );

    expect(response.status).toBe(410);
  });

  it('does not silently swallow a honeypot submission into a 200', async () => {
    // The honeypot answers 201 with a forged Application ID so a bot cannot
    // tell it was caught. That branch must sit behind the gate, not in front of
    // it, or a closed site would still be minting IDs that mean nothing.
    const response = await applyPOST(
      new Request('https://ucraft.uz/api/apply', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp() },
        body: JSON.stringify({
          slug: 'fully-funded',
          locale: 'en',
          values: { fullName: 'A B', website: 'http://spam.example' },
        }),
      }),
    );

    expect(response.status).toBe(410);
    expect(appendRow).not.toHaveBeenCalled();
  });

  it('answers 410 to a receipt upload and remembers nothing', async () => {
    const body = new FormData();
    body.append('file', new File(['receipt bytes'], 'payme.png', { type: 'image/png' }));
    body.append('receiptRef', 'RCP-AB12');

    const response = await receiptPOST(
      new Request('https://ucraft.uz/api/receipt', {
        method: 'POST',
        headers: { 'x-forwarded-for': nextIp() },
        body,
      }),
    );

    expect(response.status).toBe(410);
    // The privacy notice promises the document passes through and is discarded.
    // With the gate shut it must not even do that much.
    expect(pendingReceiptCount()).toBe(0);
    expect(sendTelegram).not.toHaveBeenCalled();
  });
});
