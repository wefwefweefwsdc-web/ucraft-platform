import { click } from '@/config/grantfest';

/**
 * The Click checkout link for one registration.
 *
 *   https://my.click.uz/services/pay?service_id=…&merchant_id=…&amount=49000.00
 *     &transaction_param=<registrant id>&return_url=<status page>&merchant_user_id=…
 *
 * Contains no secret: every value here is printed on the payer's screen
 * anyway. Click then calls /api/click/prepare and /api/click/complete on the
 * server, signed with the secret key, and only Complete can mark anybody paid.
 * Landing on `return_url` proves nothing and the status page treats it so.
 */
export function clickPayUrl(input: {
  registrantId: string;
  amount: number;
  returnUrl: string;
}): string {
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error(`clickPayUrl: bad amount ${input.amount}`);
  }
  const params = new URLSearchParams({
    service_id: String(click.serviceId),
    merchant_id: String(click.merchantId),
    amount: input.amount.toFixed(2),
    transaction_param: input.registrantId,
    return_url: input.returnUrl,
    merchant_user_id: String(click.merchantUserId),
  });
  return `${click.payUrl}?${params.toString()}`;
}
