import 'server-only';
import { grantFest } from '@/config/grantfest';
import type { Locale } from '@/i18n/routing';
import { mintAccessToken, mintRegistrantId } from './ids';
import type { RegistrationData } from './registrationSchema';
import type { StoreReader, StoreWriter } from './store';
import type { Registrant } from './types';

/**
 * Creating a registration — shared by the public register API and the admin
 * test tool, so a test registration is built exactly like a real one.
 *
 * Always a NEW record with a NEW token. Registering again with the same handle
 * never returns the earlier token: the handle is public, so "type a handle,
 * get that person's status link" would hand anybody someone else's invite.
 */
export function createRegistrant(
  w: StoreWriter,
  data: RegistrationData,
  opts: { locale: Locale; test?: boolean; amount?: number; now?: Date },
): Registrant {
  let amount: number = grantFest.priceUzs;
  if (opts.test) {
    amount = opts.amount ?? grantFest.priceUzs;
    if (!Number.isInteger(amount) || amount < grantFest.minTestAmountUzs || amount > grantFest.priceUzs) {
      throw new Error(`createRegistrant: test amount must be an integer ${grantFest.minTestAmountUzs}–${grantFest.priceUzs}`);
    }
  } else if (opts.amount !== undefined && opts.amount !== grantFest.priceUzs) {
    throw new Error('createRegistrant: only test registrations may set an amount');
  }

  const at = (opts.now ?? new Date()).toISOString();
  const r: Registrant = {
    id: mintRegistrantId((id) => Boolean(w.registrant(id))),
    token: mintAccessToken((token) => Boolean(w.registrantByToken(token))),
    fullName: data.fullName,
    telegram: data.telegram,
    age: data.age,
    locale: opts.locale,
    createdAt: at,
    updatedAt: at,
    amount,
    status: 'unpaid',
    invites: [],
  };
  if (opts.test) r.test = true;
  w.putRegistrant(r);
  return r;
}

/**
 * A paid, non-test registration under this handle, if any. The register API
 * refuses a second registration for it and points the person at the bot,
 * which can re-send their link once it recognises their account.
 */
export function paidRegistrationFor(reader: StoreReader, handle: string): Registrant | undefined {
  return reader.registrantsByTelegram(handle).find((r) => r.status === 'paid' && !r.test);
}
