import 'server-only';
import { after } from 'next/server';
import { click } from '@/config/grantfest';
import { serveClickCallback } from '@/lib/grantfest/click';
import { clickSecret } from '@/lib/grantfest/env';
import { notifyAdmins, onPaymentConfirmed } from '@/lib/grantfest/fulfill';
import { getStore } from '@/lib/grantfest/store';

/**
 * Click SHOP-API Complete (action 1): the card was charged, or Click reports
 * that it was not. The only place a registration becomes paid. There is no
 * deadline check here on purpose: a payment Prepare allowed before the cutoff
 * must still complete after it. The invite is sent from `after()`, once Click
 * has its answer. The logic lives in `@/lib/grantfest/click`.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request): Promise<Response> {
  return serveClickCallback('complete', req, {
    store: getStore,
    secret: () => clickSecret(),
    serviceId: click.serviceId,
    now: () => Date.now(),
    schedule: after,
    onPaid: onPaymentConfirmed,
    alert: notifyAdmins,
  });
}
