import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing, locales, Link } from '@/i18n/routing';
import { FORM_LIST, SLUGS, formBySlug } from '@/forms';
import { text } from '@/forms/types';
import { FormRenderer } from '@/components/form/FormRenderer';
import { RegistrationClosed } from '@/components/apply/RegistrationClosed';
import { registrationClosed } from '@/config/camp';

export function generateStaticParams() {
  return locales.flatMap((locale) => SLUGS.map((slug) => ({ locale, slug })));
}

export const dynamicParams = false;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  const spec = formBySlug(slug);
  if (!spec || !hasLocale(routing.locales, locale)) return {};

  if (registrationClosed) {
    const tc = await getTranslations({ locale, namespace: 'common.closed' });
    return {
      title: tc('title'),
      description: tc('lead'),
      alternates: { canonical: `/${locale}/apply/${slug}` },
      robots: { index: false, follow: true },
    };
  }

  const t = await getTranslations({ locale, namespace: 'categories' });

  return {
    title: t(`${spec.category}.cta`),
    description: t(`${spec.category}.tagline`),
    alternates: { canonical: `/${locale}/apply/${slug}` },
    // An in-progress application form has nothing to offer a search engine, and
    // an indexed form page competes with the category page that explains it.
    robots: { index: false, follow: true },
  };
}

export default async function ApplyFormPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const spec = formBySlug(slug);
  if (!spec) notFound();

  // The same panel the chooser shows, rather than a redirect to it.
  //
  // These three URLs are the ones in circulation — they are what the team
  // posted to Telegram and what applicants bookmarked half-way through. A
  // redirect would answer them by moving the address bar, which reads as a
  // broken link; answering in place says what happened at the address the
  // person actually typed. It also keeps this page free of the breadcrumb and
  // the "applying for a different category instead?" footer, both of which
  // would now be pointing at forms that no longer exist.
  if (registrationClosed) return <RegistrationClosed />;

  const t = await getTranslations('categories.chooser');
  const others = FORM_LIST.filter((f) => f.slug !== spec.slug);

  return (
    <section className="register-day pt-10 pb-[clamp(4rem,9vw,7rem)]">
      <div className="container-page">
        <nav aria-label="Breadcrumb" className="mb-8 text-[0.8125rem] text-sand-600">
          <Link href="/apply" className="link-underline font-semibold text-ink-600">
            {t('title')}
          </Link>
          <span aria-hidden className="mx-2 text-sand-400">
            /
          </span>
          <span className="font-semibold text-sand-800">{text(spec.name, locale)}</span>
        </nav>

        <FormRenderer slug={spec.slug} />

        <p className="mt-14 border-t border-sand-200 pt-7 text-[0.8125rem] text-sand-600">
          {t('switchNote')}{' '}
          {others.map((other, index) => (
            <span key={other.slug}>
              {index > 0 ? ' · ' : ''}
              <Link
                href={`/apply/${other.slug}`}
                className="link-underline font-semibold text-ink-600"
              >
                {text(other.name, locale)}
              </Link>
            </span>
          ))}
        </p>
      </div>
    </section>
  );
}
