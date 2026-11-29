#!/usr/bin/env node
/**
 * Turns the originals in assets/source/ into the exact crops the site uses.
 *
 * Run: npm run images
 *
 * Three things about the source material drive every decision here:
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
 *
 * 3. `fire.jpg` — the hero as of 6 August 2026, at the team's request — is also
 *    1280 wide, and the same no-upscaling rule applies. The previous hero was a
 *    2268px crop of day-1, so the hero is now served at roughly half the pixel
 *    width it used to be. That is the right trade: on a 1440px desktop the
 *    browser scales 1280 up by 12.5%, under a scrim, which nobody will see —
 *    whereas resampling 1280 up to 2268 in the build would ship a file twice
 *    the weight that is genuinely softer. If a larger original ever arrives,
 *    raise `width` here and nothing else needs to change.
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
    src: 'fire.jpg',
    // 16:9 from a 1280x853 frame — 1280x720, so 133 rows have to go.
    //
    // Nearly all of them come off the bottom, where the last ~90 rows are the
    // backs of empty plastic chairs: foreground clutter with no subject in it.
    // The remaining 40 come off the top, which is black roofline. That puts the
    // flame (y 270-455 in the source) at 32-58% of the crop and the ring of
    // people at 36-75% — the whole subject sits above the text block, which is
    // bottom-aligned.
    crop: { left: 0, top: 40, width: 1280, height: 720 },
    width: 1280,
  },
  {
    out: 'og.jpg',
    src: 'fire.jpg',
    crop: { left: 0, top: 60, width: 1280, height: 670 }, // 1.91:1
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
    src: 'niceman.jpg',
    // Replaced day-1.jpg on 6 August 2026 at the team's request.
    //
    // 1280x1280 square, and it must not be forced into the 4:5 portrait the old
    // Day 1 used. The group spans x 60-1230 — essentially the full width — so
    // any portrait crop takes people out of the frame, which is the one thing a
    // group photo cannot survive. 3:2 instead, matching Days 2-4.
    //
    // Vertically: heads (with two raised hands) start at y~570 and the seated
    // front row ends at y~1075. Cutting at top=320 keeps the pink cloud band at
    // y~520-590 sitting directly above them, puts the group at 29-88% of the
    // crop, and drops 320 rows of empty storm cloud and ~110 of foreground grass.
    crop: { left: 0, top: 320, width: 1280, height: 853 },
    width: 1280, // native — never upscaled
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

/**
 * orchid-100 — the pale lilac the mark sits on when it needs a ground.
 *
 * Not orchid-200 and not the logo purple: this is the icon background with the
 * #601B60 mark on top of it, and it has to stay light enough to keep that
 * legible. #601B60 on #F6E8F6 is 9.8:1.
 */
const ORCHID_100 = { r: 246, g: 232, b: 246, alpha: 1 };

/**
 * The supplied logo, cleaned up, plus the two app icons cut from it.
 *
 * The original is a 511x488 PNG with two defects that both had to be handled
 * before it could be used:
 *
 * 1. **A soft white halo.** 27,000 pixels carry alpha between 1 and 23 and are
 *    near-white — the residue of a cut-out from a white background. Invisible
 *    on white, but on the night header it renders as a grey smudge around the
 *    mark. Everything under alpha 28 is zeroed. That is below the threshold
 *    where real edge anti-aliasing lives, so the outline stays smooth.
 *
 * 2. **Dead margin.** The mark occupies 437x370 of the 511x488 canvas, off
 *    centre. Trimming to the alpha bounding box means a CSS size of 28px is
 *    28px of actual logo, and the header logo optically matches the wordmark
 *    beside it instead of floating in its own padding.
 *
 * The mark itself is left exactly as drawn — no recolour. Its purple (#601B60)
 * is 1.55:1 on the ink-950 header, which is why the header and footer set it on
 * a light chip rather than dropping it straight onto the night ground; on white
 * the same mark is 11.6:1.
 */
async function buildLogo() {
  const src = sharp(path.join(SRC, 'logo.png')).ensureAlpha();
  const { data, info } = await src.clone().raw().toBuffer({ resolveWithObject: true });

  let x0 = info.width, y0 = info.height, x1 = -1, y1 = -1;
  for (let i = 0; i < info.width * info.height; i++) {
    if (data[i * 4 + 3] < 28) {
      data[i * 4 + 3] = 0;
      continue;
    }
    const x = i % info.width;
    const y = (i / info.width) | 0;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }

  const trimmed = () =>
    sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
      .extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 });

  // 256px wide covers a 32px header mark at 3x on the densest phone screen.
  const logo = await trimmed()
    .resize({ width: 256, fit: 'inside' })
    .png({ compressionLevel: 9 })
    .toFile(path.join(OUT, 'logo.png'));
  console.log(`  logo.png             ${logo.width}x${logo.height}`.padEnd(46) + `${(logo.size / 1024).toFixed(0)} KB`);

  // The app icons. A solid ground rather than transparent: a transparent icon
  // inherits whatever the browser tab or the iOS home screen is using behind
  // it, and this mark is unreadable on a dark one. 78% inset keeps the glyph
  // clear of the corner rounding iOS applies without asking.
  for (const [file, size] of [['icon.png', 96], ['apple-icon.png', 180]]) {
    const glyph = await trimmed()
      .resize({ width: Math.round(size * 0.78), height: Math.round(size * 0.78), fit: 'inside' })
      .png()
      .toBuffer();
    const icon = await sharp({
      create: { width: size, height: size, channels: 4, background: ORCHID_100 },
    })
      .composite([{ input: glyph, gravity: 'centre' }])
      .png({ compressionLevel: 9 })
      .toFile(path.join(PUBLIC, file));
    console.log(`  ${file.padEnd(21)}${icon.width}x${icon.height}`.padEnd(46) + `${(icon.size / 1024).toFixed(0)} KB`);
  }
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
  await buildLogo();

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
