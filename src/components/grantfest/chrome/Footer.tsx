import { useTranslations } from 'next-intl';
import { grantFest } from '@/config/grantfest';
import { supportHandle, supportUrl } from '@/components/grantfest/landing/model';

/**
 * © and the one place to ask. The year is the programme's, read from the
 * config as a string: a number would come out of ICU as "2,026".
 */
export function GrantFestFooter() {
  const t = useTranslations('grantfest');

  return (
    <footer className="border-t border-gf-100 bg-white">
      <div className="gf-container flex flex-col gap-2 py-8 text-[0.9375rem] text-slate-600 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <p>{t('footer.rights', { year: grantFest.deadline.slice(0, 4) })}</p>
        <p>
          {t('footer.questions')}{' '}
          <a className="gf-link font-medium whitespace-nowrap" href={supportUrl}>
            {t('footer.telegram', { handle: supportHandle })}
          </a>
        </p>
      </div>
    </footer>
  );
}
