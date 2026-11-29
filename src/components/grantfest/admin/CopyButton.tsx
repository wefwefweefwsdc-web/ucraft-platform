'use client';

import { useEffect, useState } from 'react';
import { smallButton } from './styles';

type CopyState = 'idle' | 'copied' | 'failed';

/**
 * Copies `value` to the clipboard. The Clipboard API needs a secure context,
 * so on a plain-http local run it fails — then the visible text says how to
 * copy by hand, and the read-only field beside it is there to select.
 */
export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [state, setState] = useState<CopyState>('idle');

  useEffect(() => {
    if (state === 'idle') return;
    const t = setTimeout(() => setState('idle'), 4000);
    return () => clearTimeout(t);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState('copied');
    } catch {
      setState('failed');
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" onClick={copy} className={smallButton.secondary}>
        {state === 'copied' ? 'Copied' : label}
      </button>
      <span role="status" className="text-sm text-slate-600">
        {state === 'failed' ? 'Could not copy: select the text and press Ctrl+C.' : ''}
        <span className="sr-only">{state === 'copied' ? 'Copied to the clipboard.' : ''}</span>
      </span>
    </span>
  );
}
