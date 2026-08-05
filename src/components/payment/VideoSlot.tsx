'use client';

import { useState } from 'react';
import { paymentVideos } from '@/config/videos.generated';
import {
  youtubeGuides,
  youtubeEmbedUrl,
  youtubeWatchUrl,
  type MethodKey,
} from '@/config/paymentVideos';
import { PlayIcon } from '@/components/ui/icons';

export type { MethodKey };

/**
 * The payment guide for one method: a self-hosted file, a YouTube Short, or a
 * placeholder — in that order of preference.
 *
 * The YouTube branch renders a **facade**: our own artwork plus a play button,
 * with the iframe mounted only after a click. Four embeds loaded eagerly would
 * be roughly a megabyte of player before an applicant has watched anything, on a
 * page that is opened almost entirely on mobile data in Uzbekistan — and it
 * would hand YouTube a page view from every visitor whether or not they wanted
 * one. The click is the consent.
 *
 * Every box is 9:16 whatever it holds. These are Shorts, filmed vertically for
 * the phone the applicant is holding, and a 16:9 frame would pillarbox them into
 * a letterbox with two black bars and a video the size of a stamp.
 */
export function VideoSlot({
  method,
  methodName,
  pendingLabel,
  playLabel,
  youtubeLabel,
}: {
  method: MethodKey;
  methodName: string;
  pendingLabel: string;
  playLabel: string;
  youtubeLabel: string;
}) {
  const [playing, setPlaying] = useState(false);

  const file = paymentVideos[method];
  const youtubeId = youtubeGuides[method];

  /* A file we host ourselves always wins. */
  if (file) {
    return (
      <Frame>
        <video
          className="h-full w-full rounded-[10px] border border-sand-200 bg-ink-950"
          controls
          // metadata only: four auto-buffering tutorials would cost more than
          // the whole rest of the site.
          preload="metadata"
          playsInline
          poster={file.poster ?? undefined}
          aria-label={playLabel}
        >
          <source src={file.src} type="video/mp4" />
          {methodName}
        </video>
      </Frame>
    );
  }

  if (!youtubeId) {
    return (
      <Frame>
        <div className="flex h-full w-full flex-col items-center justify-center gap-2.5 rounded-[10px] border border-dashed border-sand-300 bg-sand-50 px-5 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-sand-100 text-sand-500">
            <PlayIcon size={18} />
          </span>
          <p className="text-[0.8125rem] leading-relaxed font-medium text-sand-600">
            {pendingLabel}
          </p>
        </div>
      </Frame>
    );
  }

  return (
    <>
      <Frame>
        {playing ? (
          <iframe
            className="h-full w-full rounded-[10px] border border-sand-200 bg-ink-950"
            src={youtubeEmbedUrl(youtubeId)}
            title={playLabel}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        ) : (
          <button
            type="button"
            onClick={() => setPlaying(true)}
            aria-label={playLabel}
            className="group relative h-full w-full overflow-hidden rounded-[10px] border border-ink-800 bg-ink-950 transition-[border-color] hover:border-butter-400 focus-visible:border-butter-400"
          >
            {/* A warm bloom behind the button, so the black box reads as a lamp
                rather than as a failed image. */}
            <span
              aria-hidden
              className="absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,rgba(255,237,162,0.22),transparent_62%)]"
            />
            <span className="relative flex h-full flex-col items-center justify-center gap-3.5">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-butter-200 text-ink-950 shadow-[0_6px_24px_rgba(255,237,162,0.35)] transition-transform duration-300 group-hover:scale-105">
                <PlayIcon size={22} />
              </span>
              <span className="px-4 text-[0.8125rem] leading-snug font-semibold text-ink-50">
                {methodName}
              </span>
            </span>
          </button>
        )}
      </Frame>

      {/* Always present, so the guide is reachable with JavaScript disabled, on a
          browser the embed refuses, and for anyone who would rather watch in the
          YouTube app. */}
      <p className="mt-3 text-center text-[0.75rem]">
        <a
          href={youtubeWatchUrl(youtubeId)}
          target="_blank"
          rel="noopener noreferrer"
          className="link-underline text-sand-600"
        >
          {youtubeLabel}
        </a>
      </p>
    </>
  );
}

/**
 * The 9:16 box every state shares.
 *
 * Capped rather than full-width: a Short stretched across a desktop card would
 * be a 600px-tall column of phone screenshot. The cap keeps all four cards the
 * same height whether their guide is a file, an embed, or still pending.
 */
function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto aspect-[9/16] w-full max-w-[248px]">{children}</div>
  );
}
