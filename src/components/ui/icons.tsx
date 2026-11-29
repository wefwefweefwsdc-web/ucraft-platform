import { cn } from '@/lib/cn';

type IconProps = { className?: string; size?: number };

function svgProps(size: number) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    focusable: 'false' as const,
  };
}

export function CheckIcon({ className, size = 18 }: IconProps) {
  return (
    <svg {...svgProps(size)} className={cn('shrink-0', className)}>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

export function CrossIcon({ className, size = 18 }: IconProps) {
  return (
    <svg {...svgProps(size)} className={cn('shrink-0', className)}>
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

export function ArrowRightIcon({ className, size = 18 }: IconProps) {
  return (
    <svg {...svgProps(size)} className={cn('shrink-0', className)}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

export function ChevronDownIcon({ className, size = 18 }: IconProps) {
  return (
    <svg {...svgProps(size)} className={cn('shrink-0', className)}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function CopyIcon({ className, size = 18 }: IconProps) {
  return (
    <svg {...svgProps(size)} className={cn('shrink-0', className)}>
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

export function PlayIcon({ className, size = 18 }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={cn('shrink-0', className)}
    >
      <path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l10.3-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14z" />
    </svg>
  );
}

export function TelegramIcon({ className, size = 18 }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={cn('shrink-0', className)}
    >
      <path d="M21.94 4.4 18.9 19.1c-.23 1.02-.84 1.27-1.7.79l-4.7-3.47-2.27 2.18c-.25.25-.46.46-.94.46l.33-4.78 8.7-7.86c.38-.34-.08-.53-.59-.19l-10.75 6.77-4.63-1.45c-1-.32-1.02-1.01.21-1.5l18.1-6.98c.84-.3 1.57.2 1.28 1.33z" />
    </svg>
  );
}

export function SearchIcon({ className, size = 18 }: IconProps) {
  return (
    <svg {...svgProps(size)} className={cn('shrink-0', className)}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.6-3.6" />
    </svg>
  );
}

export function ArrowUpIcon({ className, size = 18 }: IconProps) {
  return (
    <svg {...svgProps(size)} className={cn('shrink-0', className)}>
      <path d="M12 19V5M6 11l6-6 6 6" />
    </svg>
  );
}
