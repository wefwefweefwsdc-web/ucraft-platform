import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/routing';
import { ButtonLink, ExternalButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Reveal } from '@/components/ui/Reveal';
import { IkatDivider } from '@/components/ui/Ikat';
import { TelegramIcon } from '@/components/ui/icons';
import { camp } from '@/config/camp';

/**
 * What stands where the application forms used to be.
 *
 * Two very different people arrive here and the page has to serve both. The
 * first never applied and needs one unambiguous sentence — they are done, and
 * nothing on this page should imply otherwise or leave them hunting for a way
 * in. The second *did* apply, possibly ten minutes ago, and is here because the
 * form vanished; for them "closed" is frightening rather than informative, and
 * their real questions are whether their application survived, whether they
 * still owe money, and where the answer will arrive.
 *
 * The second group is larger and has more at stake, so the page leads with the
 * plain statement and then gives the rest of its height to them. In particular
 * the Self-Funded fee is called out rather than left to be inferred: those
 * applicants pay *after* submitting, so at the moment registration shuts there
 * is a cohort holding a live obligation and no form to remind them of it. A
 * page that only said "closed" would read to them as "never mind".
 *
 * Rendered on the server in every locale, from `common.closed`.
 */
export async function RegistrationClosed() {
  const t = await getTranslations('common.closed');
  const actions = await getTranslations('common.actions');

  const notes = [
    { key: 'applied', title: t('appliedTitle'), body: t('appliedBody') },
    { key: 'pay', title: t('payTitle'), body: t('payBody') },
    { key: 'results', title: t('resultsTitle'), body: t('resultsBody', { telegram: camp.telegram }) },
  ];

  return (
    <section className="register-day section-pad">
      <div className="container-page">
        <Reveal>
          <div className="mx-auto max-w-2xl text-center">
            <p className="eyebrow text-ember-600">{t('eyebrow')}</p>
            <span className="hairline-accent mx-auto mt-3" />
            <h1 className="text-h1 mt-5 font-display text-balance">{t('title')}</h1>
            <p className="text-lead mt-5 font-normal text-sand-700">{t('lead')}</p>
          </div>
        </Reveal>

        <Reveal delay={0.06}>
          <div className="mx-auto mt-14 grid max-w-5xl gap-5 lg:grid-cols-3">
            {notes.map((note) => (
              <Card key={note.key} className="h-full px-7 py-7">
                <h2 className="text-h3 font-display text-ink-800">{note.title}</h2>
                <p className="mt-3 text-[0.9375rem] leading-relaxed text-sand-700">{note.body}</p>
              </Card>
            ))}
          </div>
        </Reveal>

        <Reveal delay={0.1}>
          <div className="mx-auto mt-12 flex max-w-5xl flex-col items-center gap-6">
            <div className="flex flex-wrap items-center justify-center gap-4">
              <ExternalButtonLink href={camp.telegramUrl} size="lg">
                <TelegramIcon size={17} />
                {t('askUs')}
              </ExternalButtonLink>
              {/*
                Kept reachable, and deliberately so. Self-Funded applicants who
                submitted before we closed still owe the fee, and this is the
                only page left that can take them to the bank details.
              */}
              <ButtonLink href="/payment" variant="secondary" size="lg">
                {actions('howToPay')}
              </ButtonLink>
            </div>

            <p className="max-w-[60ch] text-center text-[0.875rem] leading-relaxed text-sand-600">
              {t('lostId', { telegram: camp.telegram })}
            </p>

            <Link href="/" className="link-underline text-[0.875rem] font-semibold text-ink-600">
              {t('backHome')}
            </Link>
          </div>

          <IkatDivider className="mt-14" />
        </Reveal>
      </div>
    </section>
  );
}
