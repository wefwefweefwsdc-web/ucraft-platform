import { useTranslations } from 'next-intl';
import { CheckIcon } from '@/components/ui/icons';
import { ABOUT_POINTS } from './model';

/** What Grant Fest is, and the three things every participant gets. */
export function About() {
  const t = useTranslations('grantfest');

  return (
    <section id="about" aria-labelledby="gf-about-title" className="gf-section bg-gf-50">
      <div className="gf-container grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <div className="min-w-0">
          <p className="gf-eyebrow">{t('about.eyebrow')}</p>
          <h2 id="gf-about-title" className="mt-3 text-[clamp(1.875rem,4vw,2.5rem)] leading-tight">
            {t('about.title')}
          </h2>
          <p className="mt-5 text-lg leading-relaxed text-slate-700">{t('about.lead')}</p>
        </div>

        <ul role="list" className="grid min-w-0 gap-4">
          {ABOUT_POINTS.map((key) => (
            <li key={key} className="flex gap-4 rounded-lg border border-gf-100 bg-white p-5 sm:p-6">
              <span
                aria-hidden="true"
                className="grid size-9 shrink-0 place-items-center rounded-md bg-gf-700 text-white"
              >
                <CheckIcon size={18} />
              </span>
              <div className="min-w-0">
                <h3 className="text-lg leading-snug">{t(`about.points.${key}.title`)}</h3>
                <p className="mt-1.5 text-slate-700">{t(`about.points.${key}.body`)}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
