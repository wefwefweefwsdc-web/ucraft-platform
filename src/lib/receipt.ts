/**
 * What counts as a payment receipt, agreed between the browser and the server.
 *
 * Both ends import this. The browser uses it to refuse a file before spending an
 * applicant's mobile data uploading it, and the route uses it to refuse the same
 * file again, because a client-side check is a courtesy and not a control.
 *
 * Deliberately free of browser APIs so the route can import it: the image
 * downscaling lives with the control that needs a canvas.
 */

import { ID_ALPHABET } from '@/lib/applicationId';

/**
 * 4 MB, measured after the browser has downscaled anything it could.
 *
 * A modern phone photograph is 3-8 MB, and a screenshot 0.3-2 MB; the downscale
 * puts every image well under 1 MB, so this ceiling exists for the one case that
 * cannot be resized — a PDF statement exported from a banking app, which runs to
 * a few hundred kilobytes in practice. Anything above this is not a receipt.
 *
 * It also has to stay under nginx's `client_max_body_size` for the receipt
 * location, with room for the multipart envelope. Raise one and you must raise
 * the other, or the request dies at the proxy where no code here can explain it.
 */
export const MAX_RECEIPT_BYTES = 4 * 1024 * 1024;

/** What the file picker offers, and what the server will accept. */
export const ACCEPTED_RECEIPT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
] as const;

/**
 * Extensions matter independently of the MIME type. Several Android browsers
 * hand over a file with `type === ''`, and rejecting on that alone would refuse
 * a perfectly good screenshot from the phones this camp's applicants actually
 * own.
 */
const ACCEPTED_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'pdf'];

/** The `accept` attribute for the file input. */
export const RECEIPT_ACCEPT = [...ACCEPTED_RECEIPT_TYPES, ...ACCEPTED_EXTENSIONS.map((e) => `.${e}`)].join(',');

export function isAcceptedReceipt(contentType: string, filename: string): boolean {
  const type = contentType.trim().toLowerCase();
  if ((ACCEPTED_RECEIPT_TYPES as readonly string[]).includes(type)) return true;

  // Only fall back to the extension when the browser told us nothing. A file
  // that positively declares itself something we do not accept is not rescued
  // by being named .jpg.
  if (type !== '') return false;

  const extension = filename.split('.').pop()?.toLowerCase() ?? '';
  return ACCEPTED_EXTENSIONS.includes(extension);
}

/**
 * The handle an operator uses to find one receipt among a day of them.
 *
 * It goes three places that must agree: the Telegram caption above the file, the
 * sheet row, and the applicant's own confirmation. Same alphabet as the
 * Application ID, for the same reason — somebody eventually reads it aloud.
 *
 * This is not a secret and does not need to be unguessable. It only needs to be
 * distinct from the other receipts uploaded that day, which four characters
 * comfortably manage.
 */
export function mintReceiptRef(): string {
  const bytes = new Uint8Array(4);
  globalThis.crypto.getRandomValues(bytes);
  let body = '';
  for (const byte of bytes) body += ID_ALPHABET[byte % ID_ALPHABET.length];
  return `RCP-${body}`;
}

export const RECEIPT_REF_PATTERN = /^RCP-[0-9A-Z]{4}$/;

export function isReceiptRef(value: string): boolean {
  return RECEIPT_REF_PATTERN.test(value.trim().toUpperCase());
}
