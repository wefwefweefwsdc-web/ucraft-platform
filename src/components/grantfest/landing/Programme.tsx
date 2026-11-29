import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { lessonCount, program, speakers, type SpeakerSlot } from '@/config/grantfest';
import { initials, isSpeakerKey, openSlots, slotMessageKey, speakerOrder, speakerPhoto } from './model';

/**
 * The schedule and the people teaching it.
 *
 * A real table from md up — lessons grouped by module under rowgroup
 * headers — and the same content as a list below that, where three columns
 * would not fit. Only one of the two is ever displayed, so assistive tech
 * meets the programme once.
 *
 * Names come from the config in Latin script for every locale; a slot that
 * is not confirmed yet says so instead of guessing a name.
 */
export function Programme() {
  const t = useTranslations('grantfest');

  const slot = (s: SpeakerSlot) =>
    isSpeakerKey(s) ? (
      <span className="font-medium text-gf-900">{speakers[s].name}</span>
    ) : (
      <span className="text-slate-600">{t(`program.slots.${slotMessageKey(s)}`)}</span>
    );

  return (
    <section id="program" aria-labelledby="gf-program-title" className="gf-section">
      <div className="gf-container">
        <p className="gf-eyebrow">{t('program.eyebrow')}</p>
        <h2 id="gf-program-title" className="mt-3 text-[clamp(1.875rem,4vw,2.5rem)] leading-tight">
          {t('program.title', { lessons: lessonCount, modules: program.length })}
        </h2>

        <table className="mt-10 hidden w-full border-collapse text-left md:table">
          <caption className="sr-only">{t('program.caption')}</caption>
          <thead>
            <tr className="border-b-2 border-gf-700">
              <th scope="col" className="w-24 py-3 pr-4 pl-4 text-sm font-semibold text-slate-600">
                {t('program.columns.lesson')}
              </th>
              <th scope="col" className="py-3 pr-6 text-sm font-semibold text-slate-600">
                {t('program.columns.title')}
              </th>
              <th scope="col" className="w-[32%] py-3 pr-4 text-sm font-semibold text-slate-600">
                {t('program.columns.speaker')}
              </th>
            </tr>
          </thead>
          {program.map((m) => (
            <tbody key={m.key} className="border-b border-gf-200">
              <tr>
                <th scope="rowgroup" colSpan={3} className="bg-gf-50 px-4 py-3 text-left font-normal">
                  <span className="gf-eyebrow mr-3">{t('program.module', { number: m.number })}</span>
                  <span className="font-gf-serif text-lg font-semibold text-gf-900">
                    {t(`program.modules.${m.key}.title`)}
                  </span>
                </th>
              </tr>
              {m.lessons.map((l) => (
                <tr key={l.key} className="border-t border-gf-100 align-top">
                  <th scope="row" className="py-4 pr-4 pl-4 text-left font-normal">
                    <span className="sr-only">{t('program.lesson', { number: l.number })}</span>
                    <span aria-hidden="true" className="gf-tnum font-gf-serif text-2xl leading-none font-semibold text-gf-700">
                      {l.number}
                    </span>
                  </th>
                  <td className="py-4 pr-6 text-[1.0625rem] font-medium text-gf-900">
                    {t(`program.lessons.${l.key}.title`)}
                  </td>
                  <td className="py-4 pr-4">
                    <ul role="list" className="space-y-1">
                      {l.speakers.map((s) => (
                        <li key={s}>{slot(s)}</li>
                      ))}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>

        <div className="mt-10 space-y-10 md:hidden">
          {program.map((m) => (
            <div key={m.key}>
              <h3 className="text-xl leading-snug">
                <span className="gf-eyebrow block font-gf-sans">{t('program.module', { number: m.number })}</span>
                <span className="mt-1 block">{t(`program.modules.${m.key}.title`)}</span>
              </h3>
              <ol role="list" className="mt-4 divide-y divide-gf-100 border-y border-gf-200">
                {m.lessons.map((l) => (
                  <li key={l.key} className="flex gap-4 py-4">
                    <span
                      aria-hidden="true"
                      className="gf-tnum w-6 shrink-0 font-gf-serif text-2xl leading-tight font-semibold text-gf-700"
                    >
                      {l.number}
                    </span>
                    <div className="min-w-0">
                      <p className="sr-only">{t('program.lesson', { number: l.number })}</p>
                      <p className="font-medium text-gf-900">{t(`program.lessons.${l.key}.title`)}</p>
                      <ul role="list" className="mt-1.5 space-y-0.5 text-[0.9375rem]">
                        {l.speakers.map((s) => (
                          <li key={s}>{slot(s)}</li>
                        ))}
                      </ul>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>

        {/* Directly under the schedule: no lesson date has been fixed, and the
            page must not let a table of six lessons read as a timetable. */}
        <p className="mt-8 border-l-4 border-gfgold-500 bg-gfgold-100 px-4 py-3 text-[0.9375rem] text-slate-800">
          {t('program.datesNote')}
        </p>

        <h3 className="mt-16 text-2xl">{t('program.speakersTitle')}</h3>
        <ul role="list" className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {speakerOrder.map((key) => {
            const photo = speakerPhoto(key);
            const { name } = speakers[key];
            return (
              <li key={key} className="flex items-start gap-4 rounded-lg border border-gf-200 bg-white p-5">
                {photo ? (
                  <Image
                    src={photo}
                    alt=""
                    width={64}
                    height={64}
                    className="size-16 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="grid size-16 shrink-0 place-items-center rounded-full bg-gf-100 font-gf-serif text-xl font-semibold text-gf-800"
                  >
                    {initials(name)}
                  </span>
                )}
                <div className="min-w-0">
                  <h4 className="text-lg leading-snug">{name}</h4>
                  <p className="mt-1 text-[0.9375rem] text-slate-600">{t(`speakers.${key}.bio`)}</p>
                </div>
              </li>
            );
          })}
          {openSlots.map(({ slot: s, lesson }) => (
            <li key={s} className="flex items-start gap-4 rounded-lg border border-dashed border-gf-300 p-5">
              <span
                aria-hidden="true"
                className="grid size-16 shrink-0 place-items-center rounded-full border border-dashed border-gf-300 font-gf-serif text-xl text-gf-600"
              >
                ?
              </span>
              <div className="min-w-0">
                <p className="font-gf-serif text-lg leading-snug font-semibold text-slate-700">
                  {t(`program.slots.${slotMessageKey(s)}`)}
                </p>
                <p className="mt-1 text-[0.9375rem] text-slate-600">{t('program.lesson', { number: lesson })}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
