/**
 * The payment tutorials, as YouTube Shorts.
 *
 * Two ways a guide can reach the page, in this order:
 *
 *  1. A file in `public/videos/` — picked up by scripts/scan-videos.mjs on
 *     prebuild and served from our own origin. Nothing here needs editing.
 *  2. A YouTube id below.
 *
 * Self-hosting still wins when a file exists, because a `<video>` on our own
 * domain costs one request and leaks nothing. YouTube is what we have today, and
 * embedding it is strictly better than telling an applicant to go and search for
 * the video themselves.
 *
 * Nothing is requested from YouTube until the applicant presses play — see the
 * facade in VideoSlot.tsx. On a page that exists to help someone move money,
 * silently loading four tracking iframes would be a poor trade for a thumbnail.
 */

export type MethodKey = 'uzum' | 'payme' | 'paynet' | 'ipak';

/**
 * Supplied by the organiser on 6 August 2026.
 *
 * ⚠️ `uzum` is assigned by elimination. Three of the four links arrived labelled
 * (Paynet, Ipak Yo'li, Payme) and the fourth arrived bare, with Uzum Bank the
 * only method left unaccounted for. It is almost certainly right and it is still
 * a guess — an applicant following Uzum steps inside the Payme app loses money,
 * so this wants thirty seconds of confirmation before launch.
 */
export const youtubeGuides: Partial<Record<MethodKey, string>> = {
  uzum: 'jzgrNox5B-M',
  payme: 'Z4KxyeYgUgU',
  paynet: 'hxOefKvL17k',
  ipak: '030X2-W_HF8',
};

/** Privacy-preserving host: no cookie is set until the video actually plays. */
export function youtubeEmbedUrl(id: string): string {
  return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&modestbranding=1&playsinline=1`;
}

/** Where the "watch on YouTube" fallback link points. Works with JS disabled. */
export function youtubeWatchUrl(id: string): string {
  return `https://youtube.com/shorts/${id}`;
}
