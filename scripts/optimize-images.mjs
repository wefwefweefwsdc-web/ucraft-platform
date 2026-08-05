#!/usr/bin/env node
/**
 * Turns the four originals in assets/source/ into the exact crops the site uses.
 *
 * Run: npm run images
 *
 * Two things about the source material drive every decision here:
 *
 * 1. `day-1.jpg` is not what its original extension claimed. The organiser sent
 *    it as `.DNG`, but the first three bytes are FF D8 FF and sharp reports
 *    format `MPO` (a dual-frame JPEG written by iPhone portrait mode). It reads
 *    fine, but only with `failOn: 'none'` — the default strictness rejects the
 *    trailing second frame as a corrupt stream.
 *
 * 2. `day-3.jpg` is 1280x853 and 88 KB. It is the smallest asset by an order of
 *    magnitude, so it is passed through at native size and never resized up.
 *    Its 3:2 shape is why the Journey section carries a per-day aspect ratio
 *    instead of forcing all four photos into one crop.
 */
import sharp from 'sharp';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'assets', 'source');
const OUT = path.join(root, 'src', 'assets', 'images');
const PUBLIC = path.join(root, 'public');

const read = (name) => sharp(path.join(SRC, name), { failOn: 'none' }).rotate();

/**
 * Crops are hand-placed against the actual content of each frame, not
 * algorithmic. `null` means "use the frame as it is".
 *
 * day-1 coordinate notes (2268x4032 portrait): black sky runs to y≈1615, the
 * city-light band sits 1615–1964, heads start at y≈1746 and the crouching row's
 * feet end at y≈3011.
 */
const JOBS = [
  {
    out: 'hero.jpg',
    src: 'day-1.jpg',
    // 16:9. Starts just above the heads so the city-light band forms the
    // horizon. Sits under a heavy night scrim, so it reads as atmosphere.
    crop: { left: 0, top: 1700, width: 2268, height: 1276 },
    width: 2268,
  },
  {
    out: 'og.jpg',
    src: 'day-1.jpg',
    crop: { left: 0, top: 1700, width: 2268, height: 1191 }, // 1.91:1
    width: 1200,
    // The only job that also lands in public/. Every other image is consumed by
    // a static import, but the Open Graph card is referenced by absolute URL in
    // the layout metadata — scrapers fetch https://host/og.jpg directly and
    // never see the bundler. Without this copy the file exists in the repo, the
    // build passes, and every Telegram link preview silently renders blank.
    alsoPublic: true,
  },
  {
    out: 'journey-day-1.jpg',
    src: 'day-1.jpg',
    // 4:5 and tight on the group. Portrait here is deliberate — it makes the
    // Journey row unmistakably a different photograph from the hero, which is
    // the same frame at a far wider crop.
    crop: { left: 384, top: 1420, width: 1500, height: 1875 },
    width: 1500,
  },
  {
    out: 'journey-day-2.jpg',
    src: 'day-2.jpg',
    // 3:2. Sun lands at ~29% height, the paddleboarder at ~57%.
    crop: { left: 0, top: 120, width: 1919, height: 1279 },
    width: 1919,
  },
  {
    out: 'journey-day-3.jpg',
    src: 'day-3.jpg',
    crop: null, // native 1280x853 — never upscaled
    width: 1280,
  },
  {
    out: 'journey-day-4.jpg',
    src: 'day-4.jpg',
    // 3:2 centred. The certificates fill the frame, so the crop only trims sky
    // and floor. Used uncropped-in-spirit at the organiser's request.
    crop: { left: 0, top: 222, width: 1253, height: 835 },
    width: 1253,
  },
];

async function buildGrain() {
  // A baked 128x128 tile. A live feTurbulence filter repaints on every scroll
  // frame for a texture nobody can consciously see — this costs 3 KB once.
  const size = 128;
  const px = Buffer.alloc(size * size * 4);
  // Deterministic LCG so the tile is byte-identical between builds and the
  // file does not churn in git.
  let seed = 0x5eed1234;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 0xffffffff);
  for (let i = 0; i < size * size; i++) {
    const v = 118 + Math.round(rnd() * 74); // mid-grey, narrow spread
    px[i * 4] = v;
    px[i * 4 + 1] = v;
    px[i * 4 + 2] = v;
    px[i * 4 + 3] = 255;
  }
  await sharp(px, { raw: { width: size, height: size, channels: 4 } })
    .png({ compressionLevel: 9, palette: true })
    .toFile(path.join(PUBLIC, 'grain.png'));
  console.log('  grain.png            128x128');
}

async function buildAppIcon() {
  // iOS home-screen bookmarks cannot use the SVG, and a saved-to-home-screen
  // link is a realistic way an applicant returns to a form. Rasterised from
  // public/icon.svg — hand-authored there — so the two can never drift.
  const info = await sharp(path.join(PUBLIC, 'icon.svg'), { density: 384 })
    .resize(180, 180)
    .png({ compressionLevel: 9 })
    .toFile(path.join(PUBLIC, 'apple-icon.png'));
  console.log(`  apple-icon.png       ${info.width}x${info.height}`.padEnd(46) + `${(info.size / 1024).toFixed(0)} KB`);
}

async function main() {
  await mkdir(OUT, { recursive: true });
  await mkdir(PUBLIC, { recursive: true });

  console.log('Building images →', path.relative(root, OUT));
  const manifest = [];

  for (const job of JOBS) {
    let pipe = read(job.src);
    if (job.crop) pipe = pipe.extract(job.crop);
    if (job.width) {
      const meta = job.crop ?? (await read(job.src).metadata());
      const currentWidth = job.crop ? job.crop.width : meta.width;
      // Downscale only. Upscaling a 1280px source to look "retina" just
      // ships a bigger blurry file.
      if (job.width < currentWidth) pipe = pipe.resize({ width: job.width });
    }

    const info = await pipe
      .jpeg({ quality: 82, mozjpeg: true, chromaSubsampling: '4:4:4' })
      .toFile(path.join(OUT, job.out));

    if (job.alsoPublic) {
      await copyFile(path.join(OUT, job.out), path.join(PUBLIC, job.out));
    }

    manifest.push({ file: job.out, w: info.width, h: info.height, bytes: info.size });
    console.log(
      `  ${job.out.padEnd(21)}${info.width}x${info.height}`.padEnd(46) +
        `${(info.size / 1024).toFixed(0)} KB`,
    );
  }

  await buildGrain();
  await buildAppIcon();

  await writeFile(
    path.join(OUT, 'manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
    'utf8',
  );
  console.log('\nDone. Next.js reads these via static import, which supplies');
  console.log('intrinsic width/height and the blur placeholder automatically.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
