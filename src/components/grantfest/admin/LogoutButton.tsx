'use client';

import { useState, useTransition } from 'react';
import { useRouter } from '@/i18n/routing';
import { adminPost, requestProblem } from './api';
import { smallButton } from './styles';

export function LogoutButton() {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState('');
  const busy = sending || refreshing;

  async function logout() {
    if (busy) return;
    setSending(true);
    setError('');
    const reply = await adminPost('/api/grantfest/admin/logout', {});
    setSending(false);
    if (reply.status === 200) startRefresh(() => router.refresh());
    else setError(requestProblem(reply) ?? 'Could not log out.');
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-3">
      <button type="button" onClick={logout} disabled={busy} className={smallButton.secondary}>
        {busy ? 'Logging out…' : 'Log out'}
      </button>
      <span role="status" className="text-sm text-red-800">
        {error}
      </span>
    </span>
  );
}
