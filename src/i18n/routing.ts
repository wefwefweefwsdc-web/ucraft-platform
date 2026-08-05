import { defineRouting } from 'next-intl/routing';
import { createNavigation } from 'next-intl/navigation';

export const locales = ['en', 'uz', 'ru'] as const;
export type Locale = (typeof locales)[number];

export const localeNames: Record<Locale, string> = {
  en: 'English',
  uz: "O'zbekcha",
  ru: 'Русский',
};

/** Short label for the header switcher. */
export const localeShort: Record<Locale, string> = {
  en: 'EN',
  uz: 'UZ',
  ru: 'RU',
};

/** `hreflang` values for <link rel="alternate">. */
export const localeHreflang: Record<Locale, string> = {
  en: 'en',
  uz: 'uz-UZ',
  ru: 'ru-RU',
};

export const routing = defineRouting({
  locales,
  defaultLocale: 'en',
  localePrefix: 'always',
  // Off deliberately. Uzbek browsers routinely send `ru-RU` in Accept-Language
  // regardless of what the person actually reads, so auto-detection would land
  // a large share of applicants in a locale they did not choose.
  localeDetection: false,
});

export const { Link, redirect, usePathname, useRouter, getPathname } = createNavigation(routing);
