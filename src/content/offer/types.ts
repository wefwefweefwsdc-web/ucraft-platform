/**
 * The Public Offer — shape only. The documents themselves live in ./uz, ./en
 * and ./ru and are imported exclusively by the /offer page.
 *
 * Deliberately NOT in src/messages/. src/i18n/request.ts loads every namespace
 * on every request, so a 28,000-character legal document placed there would be
 * serialised into the payload of the landing page, all three application forms,
 * and the payment page. Here it is a server-side import that reaches the client
 * only as the rendered HTML of the one page that shows it.
 *
 * The Uzbek document is the authoritative one — Article 23.7 of the Offer says
 * so. ./en and ./ru are convenience translations and the page says as much.
 */

export type OfferArticle = {
  /** "1-modda", "Article 1" — the heading as it appears in the source. */
  heading: string;
  /**
   * One entry per numbered clause. A leading "1.1." or "a)" is part of the
   * string; the renderer keys its indentation off that prefix rather than
   * needing a separate field.
   */
  clauses: string[];
};

export type OfferChapter = {
  /** "I BOB", "CHAPTER I" — omitted for the front matter block. */
  number?: string;
  title: string;
  articles: OfferArticle[];
};

export type OfferDoc = {
  title: string;
  subtitle: string;
  /** Document status, effective date, validity — the front-matter rows. */
  meta: Array<{ label: string; value: string }>;
  organiserHeading: string;
  organiser: Array<{ label: string; value: string }>;
  chapters: OfferChapter[];
  approvalHeading: string;
  approval: string[];
};
