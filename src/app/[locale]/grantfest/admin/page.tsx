import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/routing';
import { gfDeadline, gfLongDateTime, gfPath, gfPaymentCutoffMs, grantFest } from '@/config/grantfest';
import { gfButton } from '@/components/grantfest/button';
import { LoginForm } from '@/components/grantfest/admin/LoginForm';
import { LogoutButton } from '@/components/grantfest/admin/LogoutButton';
import { RegistrationsTable } from '@/components/grantfest/admin/RegistrationsTable';
import { TestTool } from '@/components/grantfest/admin/TestTool';
import { adminView, formatUzs } from '@/components/grantfest/admin/view';
import { isAdmin } from '@/lib/grantfest/adminAuth';
import { tashkentDateTime } from '@/lib/grantfest/csv';
import { adminPassword, exportKey } from '@/lib/grantfest/env';
import { getStore } from '@/lib/grantfest/store';
import { siteUrl } from '@/lib/grantfest/urls';

/**
 * The organisers' view of Grant Fest registrations.
 *
 * Dynamic because every answer depends on the cookie and on the store as it
 * is right now. English only: three operators, one language, and a
 * translated copy of this page would be three places to get a warning wrong.
 *
 * Nothing secret is rendered. The rows carry no access tokens and no invite
 * links (see `adminView`); a link leaves the server only when an operator asks
 * for that one link. The export key is never printed — only where to paste it.
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Admin',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

function Narrow({ children }: { children: ReactNode }) {
  return <div className="gf-container max-w-xl py-16 sm:py-24">{children}</div>;
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-14">
      <h2 id={id} className="text-2xl">
        {title}
      </h2>
      {children}
    </section>
  );
}

export default async function GrantFestAdminPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (locale !== 'en') redirect({ href: gfPath.admin, locale: 'en' });
  setRequestLocale('en');

  if (!adminPassword()) {
    return (
      <Narrow>
        <p className="gf-eyebrow">{grantFest.name}</p>
        <h1 className="mt-3 text-3xl">Admin</h1>
        <p className="mt-4 text-slate-800">
          Admin is disabled: set GRANTFEST_ADMIN_PASSWORD (12+ characters) on the server.
        </p>
      </Narrow>
    );
  }

  if (!(await isAdmin())) {
    return (
      <Narrow>
        <p className="gf-eyebrow">{grantFest.name}</p>
        <h1 className="mt-3 text-3xl">Admin</h1>
        <p className="mt-4 text-slate-600">For the organising team. Sessions last twelve hours.</p>
        <LoginForm />
      </Narrow>
    );
  }

  const store = await getStore();
  const nowMs = Date.now();
  const { rows, counts } = adminView(store.registrants(), (id) => store.txnsFor(id), nowMs);

  const deadlineText = gfLongDateTime('en', gfDeadline);
  const cutoffText = tashkentDateTime(gfPaymentCutoffMs);
  const rangeText = `${formatUzs(grantFest.minTestAmountUzs).replace(' UZS', '')}–${formatUzs(grantFest.priceUzs)}`;
  const importUrl = `${siteUrl()}/api/grantfest/admin/export?key=YOUR_EXPORT_KEY`;

  const stats: [label: string, value: string | number][] = [
    ['Registrations', counts.total],
    ['Paid', counts.paid],
    ['Pending', counts.pending],
    ['Unpaid or failed', counts.unpaidOrFailed],
    ['Revenue', counts.revenue],
    ['Linked the bot', counts.botLinked],
    ['Joined the group', counts.joined],
    ['Test registrations', counts.test],
  ];

  return (
    <div className="gf-container max-w-[90rem] py-10 sm:py-14">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="gf-eyebrow">{grantFest.name}</p>
          <h1 className="mt-2 text-3xl sm:text-4xl">Registrations</h1>
          <p className="mt-2 text-sm text-slate-600">
            As of {tashkentDateTime(nowMs)}, Tashkent time. Reload the page for newer figures.
          </p>
        </div>
        <LogoutButton />
      </div>

      <Section id="gf-admin-summary" title="Summary">
        <p className="mt-2 text-sm text-slate-600">
          Private to this page. Every figure except the last leaves out test registrations; revenue
          is the sum of paid, non-test registrations.
        </p>
        <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {stats.map(([label, value]) => (
            <div key={label} className="rounded-md border border-slate-300 bg-white p-4">
              <dt className="text-sm text-slate-600">{label}</dt>
              <dd className="gf-tnum mt-1 text-2xl font-semibold text-gf-900">{value}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section id="gf-admin-registrations" title="All registrations">
        <div className="mt-5">
          <RegistrationsTable rows={rows} />
        </div>
        <dl className="mt-6 grid gap-x-8 gap-y-2 text-sm text-slate-700 sm:grid-cols-2">
          <div>
            <dt className="inline font-semibold text-slate-800">Paid: </dt>
            <dd className="inline">Click confirmed the payment. The only status that grants access.</dd>
          </div>
          <div>
            <dt className="inline font-semibold text-slate-800">Pending: </dt>
            <dd className="inline">Click started a payment in the last 30 minutes and has not finished it.</dd>
          </div>
          <div>
            <dt className="inline font-semibold text-slate-800">Failed: </dt>
            <dd className="inline">The latest Click attempt was cancelled or refused. They can try again until the deadline.</dd>
          </div>
          <div>
            <dt className="inline font-semibold text-slate-800">Unpaid: </dt>
            <dd className="inline">No payment attempted, or a checkout that was abandoned.</dd>
          </div>
          <div>
            <dt className="inline font-semibold text-slate-800">Allow late payment: </dt>
            <dd className="inline">
              Keeps this person&rsquo;s Pay button after {deadlineText}, and Click takes their payment
              after its own cutoff ({cutoffText}, Tashkent time). It does not reopen registration.
            </dd>
          </div>
          <div>
            <dt className="inline font-semibold text-slate-800">Paid after deadline: </dt>
            <dd className="inline">Click completed the payment after {deadlineText}.</dd>
          </div>
        </dl>
      </Section>

      <Section id="gf-admin-export" title="Export">
        <p className="mt-2 max-w-3xl text-slate-800">
          Every registration, test ones included, oldest first. Status page links and invite links are
          never in the file.
        </p>
        <a href="/api/grantfest/admin/export" className={gfButton('secondary', 'md', 'mt-4')}>
          Download CSV
        </a>

        <h3 className="mt-8 text-lg">Google Sheets</h3>
        {exportKey() ? (
          <div className="mt-2 max-w-3xl space-y-3 text-slate-800">
            <p>
              Paste this formula into cell A1 of a private sheet, then replace <code>YOUR_EXPORT_KEY</code>{' '}
              with the value of <code>GRANTFEST_EXPORT_KEY</code> from the server&rsquo;s environment file:
            </p>
            <pre className="overflow-x-auto rounded-md border border-slate-300 bg-slate-50 p-3 text-sm">
              <code>{`=IMPORTDATA("${importUrl}")`}</code>
            </pre>
            <p className="text-sm text-slate-600">
              Anyone who can read the finished formula can read every registration, so share the sheet
              with the team only. To cut off access, change <code>GRANTFEST_EXPORT_KEY</code> on the
              server and restart the site.
            </p>
          </div>
        ) : (
          <p className="mt-2 max-w-3xl text-slate-800">
            Off. To turn it on, set <code>GRANTFEST_EXPORT_KEY</code> (24 or more characters) on the server.
          </p>
        )}
      </Section>

      <Section id="gf-admin-test" title="Test registration">
        <p className="mt-2 max-w-3xl text-slate-800">
          A test registration pays a reduced amount ({rangeText}) through the real Click flow, so the
          payment is real. It ignores the registration deadline, is marked TEST everywhere, and is left
          out of every figure above, revenue included. Once paid it receives a real invite link to the
          private group, like any other registration.
        </p>
        <div className="mt-6 max-w-3xl">
          <TestTool minAmount={grantFest.minTestAmountUzs} maxAmount={grantFest.priceUzs} rangeText={rangeText} />
        </div>
      </Section>
    </div>
  );
}
