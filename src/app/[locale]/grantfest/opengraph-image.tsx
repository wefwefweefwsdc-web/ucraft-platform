import { ImageResponse } from 'next/og';
import { grantFest, lessonCount, program } from '@/config/grantfest';

/**
 * The share card for every Grant Fest page, in place of the camp's /og.jpg.
 *
 * One image for all three locales, and Latin script only: the renderer's
 * bundled font is Latin, and a card that needs a network font to draw would
 * fail the one time it matters. The figures come from the config, so the card
 * cannot disagree with the page.
 */

export const alt = grantFest.name;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const plural = (n: number, one: string, other: string) => `${n} ${n === 1 ? one : other}`;

export default function OpengraphImage() {
  const facts = [
    plural(lessonCount, 'live lesson', 'live lessons'),
    plural(program.length, 'module', 'modules'),
    'every session recorded',
  ].join('  ·  ');

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          background: '#002045',
          color: '#ffffff',
          padding: '0 96px',
          borderBottom: '14px solid #d4a72c',
        }}
      >
        <div style={{ display: 'flex', width: 96, height: 6, background: '#f0d58e' }} />
        <div style={{ display: 'flex', marginTop: 36, fontSize: 28, letterSpacing: 5, color: '#f0d58e' }}>
          ONLINE PROGRAMME
        </div>
        <div style={{ display: 'flex', marginTop: 18, fontSize: 104, lineHeight: 1.05, letterSpacing: -1 }}>
          {grantFest.name}
        </div>
        <div style={{ display: 'flex', marginTop: 32, fontSize: 34, color: '#c7d8ee' }}>{facts}</div>
      </div>
    ),
    { ...size },
  );
}
