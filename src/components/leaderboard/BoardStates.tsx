import { getTranslations } from 'next-intl/server';
import { camp } from '@/config/camp';
import { Card } from '@/components/ui/Card';
import { ExternalButtonLink } from '@/components/ui/Button';
import { IkatDiamond } from '@/components/ui/Ikat';
import { TelegramIcon } from '@/components/ui/icons';

/**
 * The two states where there is no table to draw.
 *
 * They look similar and mean opposite things, which is exactly why they are
 * written as two components rather than one with a flag. Getting the wording
 * the wrong way round is the failure mode worth designing against: telling a
 * participant that nobody has scored when in fact the site simply has no data
 * would be a lie about the contest, and telling them the board is "being
 * updated" when it is genuinely empty would hide the one fact that makes the
 * first confirmed invite worth chasing.
 */

/** An empty scoreboard, honestly. `leaderboard: []` is the normal early state. */
export async function BoardEmpty() {
  const t = await getTranslations('leaderboard.board');

  return (
    <Card className="items-center px-7 py-12 text-center sm:px-10">
      <IkatDiamond size={22} className="text-orchid-400" />
      <h3 className="text-h3 mt-5 font-display text-ink-800">{t('emptyTitle')}</h3>
      <p className="mt-4 max-w-[52ch] text-[0.9375rem] leading-relaxed text-sand-700">
        {t('emptyBody')}
      </p>
      <div className="mt-7">
        <ExternalButtonLink href={camp.contestBotUrl}>
          <TelegramIcon size={17} />
          {t('openBot')}
        </ExternalButtonLink>
      </div>
    </Card>
  );
}

/**
 * No payload at all.
 *
 * The site holds the last push in memory, so this is what a visitor sees in the
 * window between the process starting and the bot's next sixty-second push —
 * every deploy produces one. The contest is unaffected and the copy says so:
 * this is a fact about this page, not about the standings.
 */
export async function BoardUnavailable() {
  const t = await getTranslations('leaderboard.board');

  return (
    <Card className="items-center px-7 py-12 text-center sm:px-10">
      <IkatDiamond size={22} className="text-sand-400" />
      <h3 className="text-h3 mt-5 font-display text-ink-800">{t('noDataTitle')}</h3>
      <p className="mt-4 max-w-[56ch] text-[0.9375rem] leading-relaxed text-sand-700">
        {t('noDataBody')}
      </p>
      <div className="mt-7">
        <ExternalButtonLink href={camp.contestBotUrl}>
          <TelegramIcon size={17} />
          {t('openBot')}
        </ExternalButtonLink>
      </div>
    </Card>
  );
}
