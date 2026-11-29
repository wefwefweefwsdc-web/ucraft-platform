import 'server-only';
import { after } from 'next/server';
import { click } from '@/config/grantfest';
import { serveClickCallback } from '@/lib/grantfest/click';
import { clickSecret } from '@/lib/grantfest/env';
import { notifyAdmins, onPaymentConfirmed } from '@/lib/grantfest/fulfill';
import { getStore } from '@/lib/grantfest/store';

/**
 * Click SHOP-API Prepare (action 0): may this payment go ahead? Every rule of
 * ours — the registration exists, is unpaid, the amount, the deadline — is
 * enforced here, because this is the last moment a refusal stops the charge.
 * The logic lives in `@/lib/grantfest/click`; this file only wires it up.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request): Promise<Response> {
  return serveClickCallback('prepare', req, {
    store: getStore,
    secret: () => clickSecret(),
    serviceId: click.serviceId,
    now: () => Date.now(),
    schedule: after,
    onPaid: onPaymentConfirmed,
    alert: notifyAdmins,
  });
}
