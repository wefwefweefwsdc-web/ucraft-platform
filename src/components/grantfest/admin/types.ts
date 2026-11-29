/**
 * What the admin page hands its client components. Every field is already a
 * display string or a primitive: no token, no invite link and no Date crosses
 * to the browser here. Links leave the server only through an explicit action.
 */

export type AdminStatus = 'paid' | 'pending' | 'failed' | 'unpaid';

export type InviteState =
  | { kind: 'none' }
  | { kind: 'active'; until: string }
  | { kind: 'used' | 'expired' | 'revoked' };

export type AdminRow = {
  id: string;
  fullName: string;
  /** Without the `@`. */
  telegram: string;
  age: number;
  status: AdminStatus;
  /** "49,000 UZS" */
  amount: string;
  /** `YYYY-MM-DD HH:mm`, Tashkent. */
  paidAt: string | null;
  createdAt: string;
  botLinked: boolean;
  joined: boolean;
  invite: InviteState;
  test: boolean;
  allowLate: boolean;
  /** Click completed the payment after the registration deadline. */
  paidLate: boolean;
};

/** Every figure excludes test registrations except `test` itself. */
export type AdminCounts = {
  total: number;
  paid: number;
  pending: number;
  unpaidOrFailed: number;
  test: number;
  /** "1,225,000 UZS" */
  revenue: string;
  botLinked: number;
  joined: number;
};
