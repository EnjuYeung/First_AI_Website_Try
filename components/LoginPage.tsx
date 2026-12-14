import React, { useState } from 'react';
import { ArrowRight, Globe, Lock, User } from 'lucide-react';
import { getT } from '../services/i18n';

interface Props {
  onLogin: () => void;
  lang: 'en' | 'zh';
  toggleLanguage: () => void;
}

const LoginPage: React.FC<Props> = ({ onLogin, lang, toggleLanguage }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const t = getT(lang);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsLoading(true);
    setError('');

    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ username, password, code }),
      });

      if (response.status === 403) {
        setError(t('two_factor_required'));
        return;
      }

      if (!response.ok) {
        setError(t('invalid_credentials'));
        return;
      }

      await response.json().catch(() => ({}));
      onLogin();
    } catch (loginError) {
      console.error('Login error:', loginError);
      setError(t('connection_failed') || 'Network error');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <main className="login-shell">
      <h1 className="wordmark">Subm</h1>
      <section className="login-fields">
        <button
          type="button"
          onClick={toggleLanguage}
          className="icon-control absolute right-2 top-2 flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium sm:right-4 sm:top-4"
        >
          <Globe size={16} />
          <span>{lang === 'en' ? 'English' : '中文'}</span>
        </button>

        <div className="login-form-panel w-full max-w-[368px]">
          <h2 className="font-display text-3xl font-semibold">{t('login_title')}</h2>
          <form onSubmit={handleSubmit} className="mt-9 space-y-5">
            {error && (
              <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-[var(--alert-coral)] bg-[var(--alert-coral-soft)] px-4 py-3 text-sm text-[var(--alert-coral)]">
                <span className="status-dot mt-1.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <label className="block">
              <span className="mb-2 block text-xs font-semibold text-[var(--ink-soft)]">{t('username')}</span>
              <span className="relative block">
                <User className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)]" size={18} />
                <input
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  className="w-full rounded-xl border py-3 pl-11 pr-4 outline-none transition"
                  required
                />
              </span>
            </label>

            <label className="block">
              <span className="mb-2 block text-xs font-semibold text-[var(--ink-soft)]">{t('password')}</span>
              <span className="relative block">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)]" size={18} />
                <input
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="w-full rounded-xl border py-3 pl-11 pr-4 outline-none transition"
                  required
                />
              </span>
            </label>

            <label className="block">
              <span className="mb-2 block text-xs font-semibold text-[var(--ink-soft)]">{t('two_factor')}</span>
              <span className="relative block">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)]" size={18} />
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  className="w-full rounded-xl border py-3 pl-11 pr-4 font-mono tracking-[0.18em] outline-none transition"
                  placeholder={t('two_factor_login_hint')}
                />
              </span>
            </label>

            <button
              type="submit"
              disabled={isLoading}
              className="primary-action flex w-full items-center justify-center gap-2 rounded-xl py-3.5 font-semibold transition disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isLoading ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/35 border-t-white" />
                  <span>{t('logging_in')}</span>
                </>
              ) : (
                <>
                  <span>{t('login_button')}</span>
                  <ArrowRight size={18} />
                </>
              )}
            </button>
          </form>
        </div>
      </section>
    </main>
  );
};

export default LoginPage;
