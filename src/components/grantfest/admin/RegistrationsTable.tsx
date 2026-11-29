'use client';

import { Fragment, useId, useMemo, useState, useTransition } from 'react';
import { useRouter } from '@/i18n/routing';
import { cn } from '@/lib/cn';
import { adminPost, requestProblem, type AdminReply } from './api';
import { CopyButton } from './CopyButton';
import { fieldBase, labelClass, smallButton } from './styles';
import type { AdminRow, AdminStatus, InviteState } from './types';

type StatusFilter = 'all' | AdminStatus;
type Action = 'send' | 'newLink' | 'statusLink' | 'allowLate';

type Outcome =
  | { kind: 'message'; tone: 'ok' | 'error'; text: string }
  | { kind: 'link'; label: string; value: string; note: string };

const COLUMNS = 14;

const STATUS_LABEL: Record<AdminStatus, string> = {
  paid: 'Paid',
  pending: 'Pending',
  failed: 'Failed',
  unpaid: 'Unpaid',
};

/** Each pair is 7:1 or better; the border carries the state for anyone who cannot tell the tints apart. */
const STATUS_BADGE: Record<AdminStatus, string> = {
  paid: 'border-emerald-700 bg-emerald-50 text-emerald-800',
  pending: 'border-amber-700 bg-amber-50 text-amber-900',
  failed: 'border-red-700 bg-red-50 text-red-800',
  unpaid: 'border-slate-500 bg-slate-100 text-slate-700',
};

const BADGE = 'inline-block whitespace-nowrap rounded border px-1.5 py-0.5 text-xs font-semibold';

const INVITE_FAILURE: Record<string, string> = {
  not_found: 'there is no registration with that id.',
  not_paid: 'this registration is not paid. A link is only issued once Click confirms the payment.',
  already_member: 'their linked Telegram account is already in the group, so no link is needed.',
  not_configured: 'the bot or the group is not configured on the server (GRANTFEST_BOT_TOKEN, GRANTFEST_CHANNEL_ID).',
  telegram_error: 'Telegram refused or did not answer.',
  too_many: 'too many links were created for this registration recently.',
};

function inviteText(invite: InviteState): string {
  switch (invite.kind) {
    case 'none':
      return 'None';
    case 'active':
      return `Active until ${invite.until}`;
    case 'used':
      return 'Used';
    case 'expired':
      return 'Expired';
    case 'revoked':
      return 'Revoked';
  }
}

const ok = (text: string): Outcome => ({ kind: 'message', tone: 'ok', text });
const failed = (text: string): Outcome => ({ kind: 'message', tone: 'error', text });

function outcomeFor(row: AdminRow, action: Action, reply: AdminReply): Outcome {
  const problem = requestProblem(reply);
  if (problem) return failed(problem);
  const d = reply.data;
  const handle = `@${row.telegram}`;

  switch (action) {
    case 'send':
      if (d.ok === true) return ok(`Sent to ${handle} through the bot.`);
      if (d.reason === 'not_paid') return failed('Not sent: this registration is not paid.');
      if (d.reason === 'not_linked') {
        return failed(
          `Not sent: ${handle} has not opened the bot yet, so there is no chat to message. Give them the status page link instead.`,
        );
      }
      return failed('Not sent: the bot is not configured, or Telegram refused the message.');

    case 'newLink': {
      if (d.ok === true && typeof d.link === 'string') {
        const until = typeof d.expiresAtText === 'string' && d.expiresAtText ? ` Expires ${d.expiresAtText} (Tashkent).` : '';
        return {
          kind: 'link',
          label: `New invite link for #${row.id}`,
          value: d.link,
          note: `Admits one person.${until} The previous link no longer works.`,
        };
      }
      const why = INVITE_FAILURE[String(d.reason)] ?? 'the server did not say why.';
      const detail = typeof d.detail === 'string' && d.detail ? ` Telegram said: ${d.detail}` : '';
      return failed(`No new link: ${why}${detail}`);
    }

    case 'statusLink':
      if (d.ok === true && typeof d.url === 'string') {
        return {
          kind: 'link',
          label: `Status page for #${row.id}`,
          value: d.url,
          note: `Whoever has this link can see the registration and its invite link. Send it only to ${handle}.`,
        };
      }
      return failed('Could not get the status page link.');

    case 'allowLate':
      if (d.ok === true) {
        return ok(
          d.allowLate === true
            ? `Late payment allowed for #${row.id}: Click will accept their payment after the deadline.`
            : `Late payment withdrawn for #${row.id}.`,
        );
      }
      return failed('Could not change late payment.');
  }
}

function Mark({ on }: { on: boolean }) {
  return on ? (
    <>
      <span aria-hidden="true" className="font-semibold text-emerald-800">✓</span>
      <span className="sr-only">yes</span>
    </>
  ) : (
    <>
      <span aria-hidden="true" className="text-slate-600">—</span>
      <span className="sr-only">no</span>
    </>
  );
}

function OutcomeView({ outcome, rowId, onDismiss }: { outcome: Outcome; rowId: string; onDismiss: () => void }) {
  const fieldId = `outcome-${rowId}`;
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
      {outcome.kind === 'message' ? (
        <p className={cn('text-sm font-medium', outcome.tone === 'ok' ? 'text-emerald-800' : 'text-red-800')}>
          {outcome.text}
        </p>
      ) : (
        <div className="min-w-0 flex-1 space-y-1.5">
          <label htmlFor={fieldId} className={labelClass}>
            {outcome.label}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id={fieldId}
              readOnly
              value={outcome.value}
              onFocus={(e) => e.currentTarget.select()}
              className={cn(fieldBase, 'w-full max-w-xl font-mono text-sm')}
            />
            <CopyButton value={outcome.value} />
          </div>
          <p className="text-sm text-slate-600">{outcome.note}</p>
        </div>
      )}
      <button type="button" onClick={onDismiss} className={cn(smallButton.secondary, 'self-start')}>
        Dismiss
      </button>
    </div>
  );
}

export function RegistrationsTable({ rows }: { rows: AdminRow[] }) {
  const router = useRouter();
  const uid = useId();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [showTest, setShowTest] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});
  const [announcement, setAnnouncement] = useState('');
  const [, startRefresh] = useTransition();
  // aria-disabled rather than disabled: a button that disables itself under
  // the pointer drops keyboard focus to the top of the page.
  const anyBusy = busy !== null;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^[@#]/, '');
    return rows.filter(
      (r) =>
        (showTest || !r.test) &&
        (status === 'all' || r.status === status) &&
        (!q || r.id.includes(q) || r.fullName.toLowerCase().includes(q) || r.telegram.toLowerCase().includes(q)),
    );
  }, [rows, query, status, showTest]);

  async function run(row: AdminRow, action: Action, value?: boolean) {
    if (busy) return;
    const handle = `@${row.telegram}`;
    if (
      action === 'send' &&
      !window.confirm(`Send the access message with the current invite link to ${handle} through the bot?`)
    ) {
      return;
    }
    if (
      action === 'newLink' &&
      !window.confirm(
        `Revoke the current invite link for #${row.id} (${handle}) and create a new one? The old link stops working at once.`,
      )
    ) {
      return;
    }

    setBusy(row.id);
    const reply = await adminPost('/api/grantfest/admin/action', { action, id: row.id, value });
    setBusy(null);

    const outcome = outcomeFor(row, action, reply);
    setOutcomes((prev) => ({ ...prev, [row.id]: outcome }));
    setAnnouncement(
      outcome.kind === 'message' ? outcome.text : `${outcome.label} is ready to copy, below row ${row.id}.`,
    );
    startRefresh(() => router.refresh());
  }

  function dismiss(id: string) {
    setOutcomes((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  return (
    <div>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
        <div className="w-full sm:w-72">
          <label htmlFor={`${uid}-q`} className={labelClass}>
            Search
          </label>
          <input
            id={`${uid}-q`}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Name, @handle or id"
            autoComplete="off"
            spellCheck={false}
            className={cn(fieldBase, 'mt-1.5 w-full text-[0.9375rem]')}
          />
        </div>
        <div>
          <label htmlFor={`${uid}-status`} className={labelClass}>
            Status
          </label>
          <select
            id={`${uid}-status`}
            value={status}
            onChange={(e) => setStatus(e.target.value as StatusFilter)}
            className={cn(fieldBase, 'mt-1.5 w-44 text-[0.9375rem]')}
          >
            <option value="all">All</option>
            <option value="paid">Paid</option>
            <option value="pending">Pending</option>
            <option value="unpaid">Unpaid</option>
            <option value="failed">Failed</option>
          </select>
        </div>
        <label className="inline-flex min-h-11 items-center gap-2 text-[0.9375rem] text-slate-800">
          <input
            type="checkbox"
            checked={showTest}
            onChange={(e) => setShowTest(e.target.checked)}
            className="h-4 w-4 accent-gf-700"
          />
          Show test registrations
        </label>
      </div>

      <p className="mt-4 text-sm text-slate-600" aria-live="polite">
        Showing {visible.length} of {rows.length} registration{rows.length === 1 ? '' : 's'}.
      </p>
      <p className="sr-only" role="status">
        {announcement}
      </p>

      <div
        role="region"
        aria-labelledby={`${uid}-caption`}
        tabIndex={0}
        className="mt-3 overflow-x-auto rounded-md border border-slate-300"
      >
        <table className="min-w-full border-collapse text-left text-sm">
          <caption id={`${uid}-caption`} className="sr-only">
            Registrations, newest first. Times are Tashkent time.
          </caption>
          <thead className="bg-gf-50 text-xs uppercase tracking-wide text-slate-700">
            <tr>
              {[
                'ID',
                'Full name',
                'Telegram',
                'Age',
                'Status',
                'Amount',
                'Paid at',
                'Registered',
                'Bot linked',
                'Joined',
                'Invite link',
                'Test',
                'Late payment',
                'Actions',
              ].map((h) => (
                <th key={h} scope="col" className="whitespace-nowrap border-b border-slate-300 px-3 py-2.5 font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr>
                <td colSpan={COLUMNS} className="px-3 py-6 text-center text-slate-600">
                  {rows.length === 0 ? 'No registrations yet.' : 'Nothing matches these filters.'}
                </td>
              </tr>
            )}
            {visible.map((r) => {
              const outcome = outcomes[r.id];
              const rowBusy = busy === r.id;
              return (
                <Fragment key={r.id}>
                  <tr className="border-b border-slate-200 align-top">
                    <th scope="row" className="gf-tnum whitespace-nowrap px-3 py-2.5 font-mono font-medium text-slate-800">
                      {r.id}
                    </th>
                    <td className="min-w-48 px-3 py-2.5">{r.fullName}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <a href={`https://t.me/${r.telegram}`} target="_blank" rel="noreferrer" className="gf-link">
                        @{r.telegram}
                      </a>
                    </td>
                    <td className="gf-tnum px-3 py-2.5">{r.age}</td>
                    <td className="px-3 py-2.5">
                      <span className={cn(BADGE, STATUS_BADGE[r.status])}>{STATUS_LABEL[r.status]}</span>
                    </td>
                    <td className="gf-tnum whitespace-nowrap px-3 py-2.5">{r.amount}</td>
                    <td className="gf-tnum whitespace-nowrap px-3 py-2.5">{r.paidAt ?? '—'}</td>
                    <td className="gf-tnum whitespace-nowrap px-3 py-2.5">{r.createdAt}</td>
                    <td className="px-3 py-2.5 text-center">
                      <Mark on={r.botLinked} />
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <Mark on={r.joined} />
                    </td>
                    <td className="gf-tnum min-w-36 px-3 py-2.5">{inviteText(r.invite)}</td>
                    <td className="px-3 py-2.5">
                      {r.test ? (
                        <span className={cn(BADGE, 'border-gfgold-700 bg-gfgold-100 text-gfgold-700')}>TEST</span>
                      ) : (
                        <span className="sr-only">no</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-col items-start gap-1">
                        {r.allowLate && (
                          <span className={cn(BADGE, 'border-gf-700 bg-gf-50 text-gf-700')}>Allowed</span>
                        )}
                        {r.paidLate && (
                          <span className={cn(BADGE, 'border-amber-700 bg-amber-50 text-amber-900')}>
                            Paid after deadline
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex min-w-max flex-wrap gap-2">
                        {r.status === 'paid' && r.botLinked && (
                          <button
                            type="button"
                            aria-disabled={anyBusy || undefined}
                            onClick={() => run(r, 'send')}
                            className={smallButton.primary}
                          >
                            Send link via bot
                          </button>
                        )}
                        {r.status === 'paid' && (
                          <button
                            type="button"
                            aria-disabled={anyBusy || undefined}
                            onClick={() => run(r, 'newLink')}
                            className={smallButton.secondary}
                          >
                            New link
                          </button>
                        )}
                        <button
                          type="button"
                          aria-disabled={anyBusy || undefined}
                          onClick={() => run(r, 'statusLink')}
                          className={smallButton.secondary}
                        >
                          Status page link
                        </button>
                        {r.status !== 'paid' && !r.test && (
                          <button
                            type="button"
                            aria-pressed={r.allowLate}
                            aria-disabled={anyBusy || undefined}
                            onClick={() => run(r, 'allowLate', !r.allowLate)}
                            className={r.allowLate ? smallButton.primary : smallButton.secondary}
                          >
                            {r.allowLate && <span aria-hidden="true">✓</span>}
                            Allow late payment
                          </button>
                        )}
                        {rowBusy && (
                          <span className="self-center text-sm text-slate-600">Working…</span>
                        )}
                      </div>
                    </td>
                  </tr>
                  {outcome && (
                    <tr className="border-b border-slate-200 bg-slate-50">
                      <td colSpan={COLUMNS} className="px-3 py-3">
                        <OutcomeView outcome={outcome} rowId={r.id} onDismiss={() => dismiss(r.id)} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
