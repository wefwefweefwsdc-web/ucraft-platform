'use client';

import { useCallback } from 'react';
import { useLocale } from 'next-intl';
import { text, textList, type L } from '@/forms/types';

/**
 * Resolves the localised literals carried inside the form specs.
 *
 * Question text and consent clauses live in `src/forms/*.ts` as `{en, uz, ru}`
 * objects rather than in the message catalogue — see the note at the top of
 * `src/forms/types.ts` for why. This hook is the client-side reader for them.
 */
export function useL() {
  const locale = useLocale();

  const one = useCallback((node: L | undefined) => text(node, locale), [locale]);
  const many = useCallback((nodes: L[] | undefined) => textList(nodes, locale), [locale]);

  return { t: one, list: many, locale };
}
