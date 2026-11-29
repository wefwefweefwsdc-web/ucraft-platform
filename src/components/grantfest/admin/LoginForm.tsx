'use client';

import { useId, useState, useTransition, type FormEvent } from 'react';
import { useRouter } from '@/i18n/routing';
import { gfButton } from '@/components/grantfest/button';
import { adminPost, requestProblem } from './api';
import { fieldBase, labelClass } from './styles';

/** The password form. A successful login sets the cookie; a refresh renders the dashboard. */
export function LoginForm() {
  const router = useRouter();
  const id = useId();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const busy = sending || refreshing;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (!password) {
      setError('Enter the admin password.');
      return;
    }
    setSending(true);
    setError('');
    const reply = await adminPost('/api/grantfest/admin/login', { password });
    setSending(false);

    if (reply.status === 200 && reply.data.ok === true) {
      setPassword('');
      startRefresh(() => router.refresh());
      return;
    }
    if (reply.status === 401) setError('That password is not right.');
    else if (reply.status === 429) {
      const sec = Number(reply.data.retryAfterSec);
      const minutes = Number.isFinite(sec) && sec > 0 ? Math.ceil(sec / 60) : 15;
      setError(`Too many attempts from this address. Try again in about ${minutes} minute${minutes === 1 ? '' : 's'}.`);
    } else if (reply.status === 503) setError('Admin is disabled on the server.');
    else setError(requestProblem(reply) ?? 'Could not log in. Try again.');
  }

  return (
    <form onSubmit={submit} noValidate className="mt-8 space-y-5">
      <div>
        <label htmlFor={`${id}-password`} className={labelClass}>
          Admin password
        </label>
        <input
          id={`${id}-password`}
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`${fieldBase} mt-1.5 w-full text-[0.9375rem]`}
        />
      </div>
      <p id={`${id}-error`} role="alert" className="min-h-6 text-sm font-medium text-red-800">
        {error}
      </p>
      <button type="submit" disabled={busy} className={gfButton('primary')}>
        {busy ? 'Logging in…' : 'Log in'}
      </button>
    </form>
  );
}
