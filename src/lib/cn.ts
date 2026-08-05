/**
 * Minimal class-name joiner. Deliberately not clsx + tailwind-merge — nothing
 * in this codebase conditionally overrides a Tailwind class with a conflicting
 * one, so the merge pass would be 8 KB of client JS doing nothing.
 */
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}
