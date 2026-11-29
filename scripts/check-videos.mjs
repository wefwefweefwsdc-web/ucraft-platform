/**
 * Are the payment tutorials still on YouTube, and is each one the method it
 * claims to be?
 *
 *   npm run check:videos
 *
 * Deliberately not wired into `build`. This asks a question about the world, not
 * about the code, and a network call inside a build is a build that fails on bad
 * hotel wifi. The right moment to ask is before a deploy.
 *
 * It exists because the failure it catches is silent. VideoSlot renders a facade
 * — our own artwork over a play button, with the iframe mounted only on click —
 * so a video deleted from YouTube renders identically to a live one. The Payme
 * guide was deleted at some point after the organiser supplied it and the
 * payment page went on looking perfectly healthy; the only way to find out was
 * to press play, which is to say, to be an applicant trying to pay.
 *
 * The second check is for a different mistake with the same cost. `uzum`
 * originally arrived unlabelled and was assigned by elimination, and an
 * applicant following Uzum steps inside the Payme app loses money. Since these
 * titles name their method, the config can be checked against them rather than
 * against my memory of which link was which.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = join(ROOT, 'src', 'config', 'paymentVideos.ts');

/** The word that must appear in the video's title for each method. */
const BRAND = { uzum: 'uzum', payme: 'payme', paynet: 'paynet', ipak: 'ipak' };

/**
 * The ids are read out of the TypeScript source rather than imported, so this
 * stays a plain node script with no build step in front of it. The object is a
 * flat map of string literals and is asserted non-empty below, so a rename or a
 * reformat that breaks the match is loud rather than a silent pass.
 */
function readGuides() {
  const src = readFileSync(CONFIG, 'utf8');
  const block = src.match(/youtubeGuides[^=]*=\s*\{([^}]*)\}/);
  if (!block) throw new Error(`could not find youtubeGuides in ${CONFIG}`);
  // Comments are stripped first. A withdrawn guide is commented out rather than
  // deleted, so that restoring it is one line and the reason survives — and
  // checking a line that is not shipped would report a dead video the site does
  // not serve, which is the kind of false alarm that gets a gate switched off.
  const body = block[1].replace(/\/\/.*$/gm, '');
  const guides = [...body.matchAll(/(\w+)\s*:\s*'([^']+)'/g)].map((m) => ({
    method: m[1],
    id: m[2],
  }));
  if (!guides.length) throw new Error('youtubeGuides parsed as empty');
  return guides;
}

async function check({ method, id }) {
  const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(
    `https://www.youtube.com/watch?v=${id}`,
  )}&format=json`;

  let res;
  try {
    res = await fetch(url);
  } catch (err) {
    // A network failure is not a dead video, and reporting it as one would
    // train whoever runs this to ignore it.
    return { method, id, status: 'unreachable', detail: err.message };
  }

  if (!res.ok) {
    return {
      method,
      id,
      status: 'gone',
      detail: `YouTube says ${res.status} ${res.statusText}`,
    };
  }

  const { title, author_name: author } = await res.json();
  const brand = BRAND[method];
  if (brand && !title.toLowerCase().includes(brand)) {
    return {
      method,
      id,
      status: 'mismatch',
      detail: `titled "${title}" — expected it to mention "${brand}"`,
    };
  }

  return { method, id, status: 'ok', detail: `"${title}" — ${author}` };
}

const guides = readGuides();
const results = await Promise.all(guides.map(check));

const MARK = { ok: '✓', gone: '✗', mismatch: '✗', unreachable: '?' };
for (const r of results) {
  console.log(`${MARK[r.status]} ${r.method.padEnd(7)} ${r.id.padEnd(13)} ${r.detail}`);
}

const broken = results.filter((r) => r.status === 'gone' || r.status === 'mismatch');
const unreachable = results.filter((r) => r.status === 'unreachable');

if (unreachable.length) {
  console.log(`\n${unreachable.length} could not be reached — check your connection, not the config.`);
}
if (broken.length) {
  console.log(`\n${broken.length} guide(s) need a new link from the organiser.`);
  // `process.exit(1)` here trips a libuv assertion on Windows and reports 127 —
  // the code for "command not found" — because undici's keep-alive sockets are
  // still open when the loop is torn down. Setting the code and letting node
  // finish on its own gives a plain exit 1, which is what deploy.sh reads and
  // what anyone debugging a stopped deploy expects to see.
  process.exitCode = 1;
} else if (!unreachable.length) {
  console.log(`\nall ${results.length} payment guides live`);
}
