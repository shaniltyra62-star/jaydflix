import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Mail, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
}

type AuthMode = 'signin' | 'signup' | 'reset';

export function AuthModal({ open, onClose }: AuthModalProps) {
  const { signInWithGoogle, signInWithEmail, signUpWithEmail, sendPasswordReset } =
    useAuth();

  const [mode, setMode] = useState<AuthMode>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  if (!open) return null;

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setInfoMessage(null);
  };

  const handleGoogle = async () => {
    setBusy(true);
    setError(null);
    setInfoMessage(null);
    try {
      const signedIn = await signInWithGoogle();
      if (signedIn) {
        onClose();
      }
    } catch (err: any) {
      setError(err?.message || 'Google sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    if (mode === 'reset') {
      setBusy(true);
      try {
        await sendPasswordReset(email);
        setInfoMessage(
          'Password reset link sent. Check your inbox and spam folder, then sign in with your new password.'
        );
      } catch (err: any) {
        setError(err?.message || 'Could not send password reset email.');
      } finally {
        setBusy(false);
      }
      return;
    }

    if (mode === 'signup') {
      if (displayName.trim().length < 2) {
        setError('Display name must be at least 2 characters.');
        return;
      }
      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      setBusy(true);
      try {
        const result = await signUpWithEmail(displayName, email, password);
        if (result.profile) {
          onClose();
        }
      } catch (err: any) {
        setError(err?.message || 'Could not create your account.');
      } finally {
        setBusy(false);
      }
      return;
    }

    setBusy(true);
    try {
      const signedIn = await signInWithEmail(email, password);
      if (signedIn) {
        onClose();
      }
    } catch (err: any) {
      setError(err?.message || 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="JaydFlix Account authentication"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
    >
      <div className="relative max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/10 bg-[#11131A] p-6 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close authentication modal"
          className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-5 pr-8">
          <p className="text-xs font-medium text-[#38BDF8]">JaydFlix Account</p>
          <h2 className="mt-1 font-display text-2xl font-bold text-white">
            {mode === 'signin'
              ? 'Sign in to watch'
              : mode === 'signup'
              ? 'Create your free account'
              : 'Reset your password'}
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            {mode === 'reset'
              ? 'Enter your email address to receive a password reset link.'
              : 'Stream movies, save watchlists, and resume across devices.'}
          </p>
        </div>

        {mode !== 'reset' && (
          <div className="mb-5 grid grid-cols-2 gap-1.5 rounded-xl border border-white/8 bg-[#08090D] p-1">
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                mode === 'signin'
                  ? 'bg-[#7C3AED] text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('signup')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                mode === 'signup'
                  ? 'bg-[#7C3AED] text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Create Account
            </button>
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-red-200">
            {error}
          </div>
        )}

        {infoMessage && (
          <div className="mb-4 rounded-xl border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-3.5 py-2.5 text-xs leading-relaxed text-sky-100">
            {infoMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'signup' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Display name
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                autoComplete="name"
                placeholder="How your name appears"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#08090D] px-3.5 text-sm text-white placeholder-slate-500 focus:border-[#38BDF8] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Email address
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="email"
                required
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#08090D] pl-10 pr-3.5 text-sm text-white placeholder-slate-500 focus:border-[#38BDF8] focus:outline-none"
              />
            </div>
          </div>

          {mode !== 'reset' && (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-300">Password</label>
                {mode === 'signin' && (
                  <button
                    type="button"
                    onClick={() => switchMode('reset')}
                    className="text-xs font-medium text-[#38BDF8] hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  placeholder={mode === 'signup' ? 'Minimum 6 characters' : 'Enter password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#08090D] pl-10 pr-10 text-sm text-white placeholder-slate-500 focus:border-[#38BDF8] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:text-white"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          )}

          {mode === 'signup' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Confirm password
              </label>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                placeholder="Re-enter password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#08090D] px-3.5 text-sm text-white placeholder-slate-500 focus:border-[#38BDF8] focus:outline-none"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] w-full rounded-xl bg-[#7C3AED] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#6D28D9] disabled:opacity-50"
          >
            {busy
              ? 'Please wait...'
              : mode === 'signin'
              ? 'Sign In'
              : mode === 'signup'
              ? 'Create Account'
              : 'Send Reset Link'}
          </button>
        </form>

        {mode === 'reset' ? (
          <button
            type="button"
            onClick={() => switchMode('signin')}
            className="mt-4 w-full text-center text-xs font-medium text-slate-300 hover:text-[#38BDF8]"
          >
            Back to Sign In
          </button>
        ) : (
          <>
            <div className="my-4 flex items-center gap-3">
              <div className="h-px flex-1 bg-white/10" />
              <span className="text-[11px] font-medium text-slate-500">or</span>
              <div className="h-px flex-1 bg-white/10" />
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleGoogle}
              className="flex min-h-[44px] w-full items-center justify-center gap-3 rounded-xl border border-white/12 bg-[#181B26] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:border-[#38BDF8]/50 hover:bg-[#1E2230] disabled:opacity-50"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              <span>Continue with Google</span>
            </button>
          </>
        )}

        <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-white/8 bg-[#08090D] p-3.5 text-xs text-slate-400">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#38BDF8]" />
          <p className="leading-relaxed">
            Your watchlist, watch progress, and authorized downloads sync automatically across devices.
          </p>
        </div>
      </div>
    </div>
  );
}
