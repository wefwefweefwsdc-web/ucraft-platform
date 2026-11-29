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
 * Supplied by the organiser on 6 August 2026, Payme re-supplied the same day.
 *
 * `uzum` was assigned by elimination — three links arrived labelled and the
 * fourth arrived bare — and that guess is now confirmed rather than inferred:
 * every id here was checked against YouTube's own metadata, and each resolves to
 * a video on the organiser's channel whose title names the matching method
 * ("Uzum Bank orqali UCraft Camp ga to'lov", and so on).
 *
 * Payme's original id was deleted from YouTube after it was supplied, and
 * nothing on the site gave that away. VideoSlot renders a facade — our own
 * artwork over a play button, no iframe until a click — so a dead guide looks
 * exactly like a live one until an applicant presses play, on the page whose
 * entire job is helping them move money. `npm run check:videos` is what notices
 * now; run it before a deploy.
 */
export const youtubeGuides: Partial<Record<MethodKey, string>> = {
  uzum: 'jzgrNox5B-M',
  // payme: 'wzAJDjgUHV4',
  //
  // Withdrawn on 7 August 2026. This is the *replacement* Payme link, supplied
  // after the first one was deleted, and YouTube now answers 404 for it too.
  // Left commented rather than removed so restoring it is one line when the
  // organiser sends a working link — and so the next person reads why.
  //
  // The Payme method card still renders, with its "guide coming soon"
  // placeholder occupying the identical box so nothing reflows. That is the
  // honest state: an applicant who presses play on a deleted video learns
  // nothing except that we did not check, and they are on the page where they
  // are trying to pay us.
  //
  // Note for whoever restores this: the guides all demonstrate the *account*
  // transfer, which is why camp.ts keeps the account even though the card is
  // easier. There are three of them, not four.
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
