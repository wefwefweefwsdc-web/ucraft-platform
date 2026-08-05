import Image, { type StaticImageData } from 'next/image';
import { cn } from '@/lib/cn';

/**
 * The lamplight mat.
 *
 * Three of the four photographs are near-black — the Day 1 frame is 86.7%
 * #100D0C and Day 3 is 86.1% #0D0B0D. Dropped straight onto a page they read as
 * underexposed accidents. Framed in a warm mat with a butter hairline and a
 * three-layer shadow whose outermost ring is a warm bloom rather than a grey
 * blur, the same frames read as deliberately lit night photography.
 *
 * `sizes` is required rather than optional: without it Next serves the largest
 * candidate to every phone in the country, which on a Slow-4G connection is the
 * difference between a two-second and an eleven-second Journey section.
 */
export function Photo({
  src,
  alt,
  sizes,
  className,
  imgClassName,
  priority = false,
  quality = 82,
}: {
  src: StaticImageData;
  alt: string;
  sizes: string;
  className?: string;
  imgClassName?: string;
  priority?: boolean;
  quality?: number;
}) {
  return (
    <div className={cn('photo-mat', className)}>
      <div>
        <Image
          src={src}
          alt={alt}
          sizes={sizes}
          placeholder="blur"
          priority={priority}
          quality={quality}
          className={cn('h-auto w-full object-cover', imgClassName)}
        />
      </div>
    </div>
  );
}
