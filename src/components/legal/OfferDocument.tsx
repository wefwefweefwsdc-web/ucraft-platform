import type { OfferDoc } from '@/content/offer';

/**
 * Renders the Public Offer.
 *
 * The clause prefixes ("1.1.", "a)") are part of the strings rather than fields
 * on the type, because that is how they exist in the signed PDF and splitting
 * them out would invite renumbering. This component only reads them back off the
 * front of the string to decide indentation and weight — if a prefix is missing
 * or unusual, the clause still renders, just as a plain paragraph.
 */

/** "1.1.", "23.13." — a numbered clause. */
const NUMBERED = /^(\d+\.\d+\.)\s+([\s\S]+)$/;
/** "a)", "k)" — a lettered sub-item under the clause above it. */
const LETTERED = /^([a-z]\))\s+([\s\S]+)$/;
/** "Organiser — the person who…" — a definition, only in Chapter II. */
const DEFINITION = /^([^—]{2,64})\s—\s([\s\S]+)$/;

function Clause({ text }: { text: string }) {
  const lettered = LETTERED.exec(text);
  if (lettered) {
    return (
      <p className="mt-2 pl-5 text-[0.9375rem] leading-[1.75] text-sand-700">
        <span className="mr-1.5 font-medium text-ink-700 tabular-nums">{lettered[1]}</span>
        {lettered[2]}
      </p>
    );
  }

  const numbered = NUMBERED.exec(text);
  if (numbered) {
    return (
      <p className="mt-3.5 text-[0.9375rem] leading-[1.75] text-sand-700">
        <span className="mr-1 font-medium text-ink-700 tabular-nums">{numbered[1]}</span>
        {numbered[2]}
      </p>
    );
  }

  const definition = DEFINITION.exec(text);
  if (definition) {
    return (
      <p className="mt-3.5 text-[0.9375rem] leading-[1.75] text-sand-700">
        <span className="font-semibold text-ink-800">{definition[1]}</span> — {definition[2]}
      </p>
    );
  }

  return <p className="mt-3.5 text-[0.9375rem] leading-[1.75] text-sand-700">{text}</p>;
}

/** Stable, locale-independent anchors: the chapter's position in the document. */
const chapterId = (index: number) => `chapter-${index + 1}`;

export function OfferContents({ doc, label }: { doc: OfferDoc; label: string }) {
  return (
    <nav aria-labelledby="offer-contents" className="mt-10">
      <h2 id="offer-contents" className="eyebrow text-ink-600">
        {label}
      </h2>
      <span className="hairline-accent mt-3" />
      <ol className="mt-5 space-y-1.5">
        {doc.chapters.map((chapter, i) => (
          <li key={chapterId(i)} className="text-[0.875rem] leading-[1.6]">
            <a href={`#${chapterId(i)}`} className="link-underline text-sand-700">
              {chapter.number ? (
                <span className="mr-1.5 font-medium text-ink-700 tabular-nums">
                  {chapter.number}
                </span>
              ) : null}
              {chapter.title}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function OfferFrontMatter({ doc }: { doc: OfferDoc }) {
  return (
    <div className="rounded-[16px] border border-sand-200 bg-sand-50 p-6 sm:p-7">
      <dl className="space-y-2.5">
        {doc.meta.map((row) => (
          <div key={row.label} className="flex flex-wrap gap-x-2 text-[0.875rem] leading-[1.6]">
            <dt className="font-medium text-ink-800">{row.label}:</dt>
            <dd className="text-sand-700">{row.value}</dd>
          </div>
        ))}
      </dl>

      <h2 className="mt-6 border-t border-sand-200 pt-5 font-display text-[1.0625rem] font-semibold text-ink-900">
        {doc.organiserHeading}
      </h2>
      <dl className="mt-3.5 space-y-3">
        {doc.organiser.map((row) => (
          <div key={row.label} className="text-[0.875rem] leading-[1.65]">
            <dt className="font-medium text-ink-800">{row.label}</dt>
            <dd className="mt-0.5 text-sand-700">{row.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function OfferBody({ doc }: { doc: OfferDoc }) {
  return (
    <div className="mt-14">
      {doc.chapters.map((chapter, i) => (
        <section
          key={chapterId(i)}
          id={chapterId(i)}
          className="scroll-mt-24 border-t border-sand-200 pt-9 pb-9 first:border-t-0 first:pt-0"
        >
          {chapter.number ? (
            <p className="eyebrow text-ink-600">{chapter.number}</p>
          ) : null}
          <h2 className="mt-2 font-display text-[1.375rem] leading-tight font-semibold text-ink-900">
            {chapter.title}
          </h2>

          {chapter.articles.map((article) => (
            <div key={article.heading} className="mt-7">
              <h3 className="font-display text-[1.0625rem] font-semibold text-ink-800">
                {article.heading}
              </h3>
              {article.clauses.map((clause, c) => (
                <Clause key={c} text={clause} />
              ))}
            </div>
          ))}
        </section>
      ))}

      <section className="border-t border-sand-200 pt-9">
        <h2 className="font-display text-[1.375rem] leading-tight font-semibold text-ink-900">
          {doc.approvalHeading}
        </h2>
        {doc.approval.map((paragraph, i) => (
          <p key={i} className="mt-3.5 text-[0.9375rem] leading-[1.75] text-sand-700">
            {paragraph}
          </p>
        ))}
      </section>
    </div>
  );
}
