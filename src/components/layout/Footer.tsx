import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/routing';
import { IkatBand } from '@/components/ui/Ikat';
import { Logo } from '@/components/ui/Logo';
import { camp, registrationClosed } from '@/config/camp';

/**
 * Support runs through Telegram only.
 *
 * The organiser's source document lists a personal Gmail address on the line
 * directly above what reads as an account name — that pair is deliberately not
 * published here or anywhere else on the site.
 */
export async function Footer() {
  const t = await getTranslations('common');
  const tn = await getTranslations('nav');
  const ta = await getTranslations('common.actions');
  const year = new Date().getFullYear();

  return (
    <footer className="register-night relative">
      <div className="text-orchid-300/25">
        <IkatBand height={16} id="ikat-footer" opacity={0.9} />
      </div>

      <div className="container-page py-14 md:py-16">
        <div className="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr]">
          <div>
            <div className="flex items-center gap-2.5">
              <Logo size={38} />
              <span className="font-display text-lg leading-none font-bold text-ink-50">
                UCraft
                <span className="ms-1.5 font-sans text-[0.6875rem] font-semibold tracking-[0.18em] text-orchid-200/80 uppercase">
                  Bukhara Camp 2026
                </span>
              </span>
            </div>
            <p className="mt-4 max-w-[38ch] text-[0.9375rem] leading-relaxed font-normal text-ink-100/70">
              {t('footer.blurb')}
            </p>

            <a
              href={camp.telegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-6 inline-flex items-center gap-2 rounded-full border border-orchid-200/35 px-4 py-2.5 text-[0.875rem] font-semibold text-orchid-100 transition-colors hover:bg-orchid-200/12"
            >
              <TelegramIcon />@{camp.telegram}
            </a>
          </div>

          <nav aria-label={tn('primary')}>
            <h2 className="eyebrow text-orchid-200">{t('footer.explore')}</h2>
            <ul className="mt-4 space-y-2.5 text-[0.9375rem] font-normal">
              {(['about', 'categories', 'journey', 'faq'] as const).map((k) => (
                <li key={k}>
                  <Link
                    href={`/#${k}`}
                    className="text-ink-100/75 transition-colors hover:text-orchid-200"
                  >
                    {tn(k)}
                  </Link>
                </li>
              ))}
              <li>
                <Link href="/apply" className="text-ink-100/75 transition-colors hover:text-orchid-200">
                  {registrationClosed ? ta('closed') : tn('apply')}
                </Link>
              </li>
              <li>
                <Link
                  href="/payment"
                  className="text-ink-100/75 transition-colors hover:text-orchid-200"
                >
                  {tn('payment')}
                </Link>
              </li>
            </ul>
          </nav>

          <nav aria-label={t('footer.legal')}>
            <h2 className="eyebrow text-orchid-200">{t('footer.legal')}</h2>
            <ul className="mt-4 space-y-2.5 text-[0.9375rem] font-normal">
              <li>
                <Link href="/offer" className="text-ink-100/75 transition-colors hover:text-orchid-200">
                  {t('footer.offer')}
                </Link>
              </li>
              <li>
                <Link
                  href="/privacy"
                  className="text-ink-100/75 transition-colors hover:text-orchid-200"
                >
                  {t('footer.privacy')}
                </Link>
              </li>
            </ul>
          </nav>
        </div>

        <div className="mt-12 border-t border-ink-800/70 pt-6">
          {/* Required wherever a binding document is published in more than one
              language — the consent clauses are the binding text. */}
          {/* /50 and /45 measured 4.4:1 and 3.8:1 on the night ground — under AA
              for 13px text. These land at 6.4:1 and 5.8:1 and still read as fine
              print. Fine print that states which language version prevails is
              exactly the fine print that has to be legible. */}
          <p className="text-[0.8125rem] leading-relaxed font-normal text-ink-100/65">
            {t('footer.languagePrevails')}
          </p>
          <p className="mt-3 text-[0.8125rem] font-normal text-ink-100/60">
            © {year} UCraft. {t('footer.rights')}
          </p>
        </div>
      </div>
    </footer>
  );
}

function TelegramIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M21.9 4.3 18.7 19c-.24 1.06-.87 1.32-1.77.82l-4.9-3.6-2.36 2.27c-.26.26-.48.48-.99.48l.35-5 9.1-8.22c.4-.35-.08-.55-.62-.2L6.26 12.1 1.4 10.6c-1.05-.33-1.07-1.05.22-1.56L20.53 2.7c.88-.32 1.65.2 1.37 1.6z" />
    </svg>
  );
}
