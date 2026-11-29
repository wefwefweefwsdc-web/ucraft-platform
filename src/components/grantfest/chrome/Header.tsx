import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { gfPath, grantFest } from '@/config/grantfest';
import { LiveRegisterButton } from '@/components/grantfest/landing/LiveRegisterButton';
import { NAV_ITEMS } from '@/components/grantfest/landing/model';
import type { PhaseClock } from '@/components/grantfest/landing/phase';
import { LanguageSwitcher } from './LanguageSwitcher';
import { MobileMenu } from './MobileMenu';

/** "UCraft Grant Fest" → ["UCraft", "Grant Fest"], for the two-line wordmark. */
const [ORG, ...REST] = grantFest.name.split(' ');
const PROGRAMME = REST.join(' ');

/**
 * Grant Fest's own bar: the wordmark home, the landing's sections, the
 * languages, and Register while registration is open.
 *
 * Section links are `/grantfest#id` rather than bare `#id`, so they also work
 * from the register and status pages. From xl down they move into the
 * disclosure menu, and below md the Register button moves in with them —
 * that is what keeps the bar inside 360px in Russian.
 */
export function GrantFestHeader({ clock }: { clock: PhaseClock }) {
  const t = useTranslations('grantfest');
  const register = t('actions.register');
  const links = NAV_ITEMS.map((id) => ({ id, href: `${gfPath.home}#${id}`, label: t(`nav.${id}`) }));

  return (
    // Sticky is the containing block the mobile panel opens under.
    <header className="sticky top-0 z-40 border-b border-gf-100 bg-white">
      <div className="gf-container flex h-16 items-center gap-2 sm:gap-3">
        <Link
          href={gfPath.home}
          aria-label={grantFest.name}
          className="mr-auto flex min-w-0 items-center gap-2.5 rounded-sm no-underline"
        >
          <span aria-hidden="true" className="h-9 w-1 shrink-0 bg-gfgold-500" />
          <span aria-hidden="true" className="flex min-w-0 flex-col leading-none">
            <span className="text-[0.6875rem] font-semibold tracking-[0.16em] text-gf-600 uppercase">{ORG}</span>
            <span className="mt-1 font-gf-serif text-[1.1875rem] font-semibold whitespace-nowrap text-gf-900">
              {PROGRAMME}
            </span>
          </span>
        </Link>

        <nav aria-label={t('nav.label')} className="hidden xl:block">
          <ul role="list" className="flex items-center gap-0.5">
            {links.map((l) => (
              <li key={l.id}>
                <Link
                  href={l.href}
                  className="inline-flex min-h-11 items-center rounded-md px-3 text-[0.9375rem] font-medium text-slate-700 no-underline transition-colors hover:bg-gf-50 hover:text-gf-900"
                >
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <LanguageSwitcher label={t('header.languages')} />

        {/* A wrapper, because the button's own classes set `display`. */}
        <div className="hidden md:block">
          <LiveRegisterButton clock={clock} href={gfPath.register} label={register} />
        </div>

        <MobileMenu label={t('header.menu')}>
          <nav aria-label={t('nav.label')} className="gf-container py-3">
            <ul role="list" className="divide-y divide-gf-100">
              {links.map((l) => (
                <li key={l.id}>
                  <Link
                    href={l.href}
                    className="flex min-h-12 items-center py-2 text-base font-medium text-gf-900 no-underline hover:text-gf-700"
                  >
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          {clock.phase !== 'closed' && (
            <div className="gf-container pb-5 md:hidden">
              <LiveRegisterButton clock={clock} href={gfPath.register} label={register} className="w-full" />
            </div>
          )}
        </MobileMenu>
      </div>
    </header>
  );
}
