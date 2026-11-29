import { useTranslations } from 'next-intl';

/**
 * Keeps each hyphenated word ("one-on-one", "yakkama-yakka") on one line:
 * browsers break after a hyphen, which split the heading as "one-on- / one".
 */
function keepHyphenatedWordsWhole(text: string) {
  return text.split(/(\S*-\S*)/).map((part, i) =>
    part.includes('-') ? (
      <span key={i} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/**
 * The bonus, stated exactly as the organisers did and no further: who gets a
 * consultation, how many, and on what terms are not decided here.
 */
export function Bonus() {
  const t = useTranslations('grantfest');

  return (
    <section id="bonus" aria-labelledby="gf-bonus-title" className="gf-section bg-gf-50">
      <div className="gf-container">
        <div className="rounded-lg border border-gfgold-500 bg-gfgold-100 px-6 py-10 sm:px-12 sm:py-14">
          {/* gfgold-700 is the only gold that passes as text on this ground (4.81:1). */}
          <p className="gf-eyebrow text-gfgold-700">{t('bonus.eyebrow')}</p>
          <h2 id="gf-bonus-title" className="mt-3 max-w-[24ch] text-[clamp(1.875rem,4vw,2.5rem)] leading-tight">
            {keepHyphenatedWordsWhole(t('bonus.title'))}
          </h2>
          <p className="mt-4 max-w-[40rem] text-lg leading-relaxed text-slate-800">{t('bonus.body')}</p>
        </div>
      </div>
    </section>
  );
}
