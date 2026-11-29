import { getTranslations } from 'next-intl/server';
import { gfPath, grantFest } from '@/config/grantfest';
import { gfButton } from '@/components/grantfest/button';
import { externalLink } from '@/components/grantfest/flow/links';
import { Link } from '@/i18n/routing';

/**
 * A malformed or unknown status token. Deliberately the same answer for both,
 * so the page does not help anybody guess which tokens exist.
 */
export default async function GrantFestStatusNotFound() {
  const t = await getTranslations('grantfestFlow');
  const support = externalLink(grantFest.support.url, t('opensNewTab'));

  return (
    <section className="gf-section">
      <div className="gf-container max-w-3xl">
        <h1 className="text-3xl leading-tight sm:text-4xl">{t('notFound.title')}</h1>
        <p className="mt-4 text-lg text-slate-800">
          {t.rich('notFound.text', { handle: grantFest.support.handle, support })}
        </p>
        <Link href={gfPath.register} className={gfButton('primary', 'lg', 'mt-8 w-full sm:w-auto')}>
          {t('notFound.register')}
        </Link>
      </div>
    </section>
  );
}
