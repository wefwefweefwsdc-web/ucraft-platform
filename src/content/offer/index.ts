import type { Locale } from '@/i18n/routing';
import type { OfferDoc } from './types';
import { offerUz } from './uz';
import { offerEn } from './en';
import { offerRu } from './ru';

export type { OfferDoc, OfferChapter, OfferArticle } from './types';

/**
 * Locale → document. Only /offer imports this, so the ~28,000 characters per
 * language stay out of every other route's payload — see ./types for why that
 * matters here specifically.
 */
const docs: Record<Locale, OfferDoc> = {
  uz: offerUz,
  en: offerEn,
  ru: offerRu,
};

export function getOfferDoc(locale: Locale): OfferDoc {
  return docs[locale];
}

/** The signed original, served from public/. Uzbek — it is the binding text. */
export const OFFER_PDF = '/ommaviy-oferta-uz.pdf';
