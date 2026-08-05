import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing, locales, Link } from '@/i18n/routing';
import { FORM_LIST, SLUGS, formBySlug } from '@/forms';
import { text } from '@/forms/types';
import { FormRenderer } from '@/components/form/FormRenderer';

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
