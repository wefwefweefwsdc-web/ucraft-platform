/**
 * One definition of "a word", shared by the live counter and the validator.
 *
 * If the counter and the schema ever disagree, an applicant watches a green
 * "in range" indicator and then gets told the answer is too short — which is
 * the single most demoralising thing this form could do to someone who has just
 * written three essays.
 */
export function countWords(value: string | undefined | null): number {
  if (!value) return 0;
  return value.trim().split(/\s+/).filter(Boolean).length;
}

export type WordState = 'empty' | 'short' | 'ok' | 'over';

export function wordState(
  count: number,
  min: number | undefined,
  max: number | undefined,
): WordState {
  if (count === 0) return 'empty';
  if (max !== undefined && count > max) return 'over';
  if (min !== undefined && count < min) return 'short';
  return 'ok';
}
