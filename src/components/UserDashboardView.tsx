import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  Clock,
  Download,
  LogOut,
  MailCheck,
  RefreshCw,
  Settings,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { updateProfile } from 'firebase/auth';
import { useAuth } from '../context/AuthContext';
import { updateUserDisplayNameInFirestore } from '../lib/cinevaFirebase';
import { auth } from '../lib/firebase';
import { formatBytes, formatTimecode, type Movie } from '../types';
import { MovieCard } from './MovieCard';

interface UserDashboardViewProps {
  initialSection?: 'overview' | 'downloads';
  onSelectMovie: (movie: Movie) => void;
  onPlayMovie: (movie: Movie, resumeSeconds?: number) => void;
  onRequireAuth: () => void;
  onOpenStudio?: () => void;
}

export function UserDashboardView({
  initialSection = 'overview',
  onSelectMovie,
  onPlayMovie,
  onRequireAuth,
  onOpenStudio,
}: UserDashboardViewProps) {
  const {
    user,
    library,
    watchlistIds,
    toggleWatchlist,
    refreshSession,
    resendVerificationEmail,
    changePassword,
    logout,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<
    'overview' | 'history' | 'downloads' | 'watchlist' | 'settings'
  >(initialSection === 'downloads' ? 'downloads' : 'overview');

  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.displayName) {
      setDisplayName(user.displayName);
    }
  }, [user?.displayName]);

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <UserIcon className="mx-auto h-10 w-10 text-[#38BDF8]" />
        <h1 className="mt-4 font-display text-2xl font-bold text-white">
          Sign in to view your dashboard
        </h1>
        <p className="mt-2 text-sm text-slate-400">
          Access your continue watching queue, watch history, offline downloads, and profile settings.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="mt-6 min-h-[44px] rounded-xl bg-[#7C3AED] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#6D28D9]"
        >
          Sign In
        </button>
      </div>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const cleanName = displayName.trim().slice(0, 80);
      if (cleanName.length < 2) {
        throw new Error('Display name must be at least 2 characters.');
      }
      if (auth.currentUser) {
        await updateProfile(auth.currentUser, { displayName: cleanName }).catch(
          () => {}
        );
      }
      await updateUserDisplayNameInFirestore(user.uid, cleanName);
      await refreshSession();
      setStatusMsg('Profile updated.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to update profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async () => {
    setVerifyBusy(true);
    setVerifyMsg(null);
    try {
      await resendVerificationEmail();
      setVerifyMsg('Verification email sent. Check your inbox and spam folder.');
    } catch (err: any) {
      setVerifyMsg(err?.message || 'Could not send verification email.');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleRefreshVerification = async () => {
    setVerifyBusy(true);
    setVerifyMsg(null);
    try {
      await refreshSession();
      setVerifyMsg(
        auth.currentUser?.emailVerified
          ? 'Email verified! Your account status is now up to date.'
          : 'Not verified yet. Open the verification link in your inbox, then click Refresh.'
      );
    } catch {
      setVerifyMsg('Could not refresh status. Try again.');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordStatus(null);
    setPasswordError(null);
    if (newPassword.length < 6) {
      setPasswordError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }
    setPasswordBusy(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordStatus('Password updated successfully.');
    } catch (err: any) {
      setPasswordError(err?.message || 'Failed to update password.');
    } finally {
      setPasswordBusy(false);
    }
  };

  const tabs: Array<{ id: typeof activeTab; label: string; icon: typeof UserIcon }> = [
    { id: 'overview', label: 'Overview', icon: UserIcon },
    { id: 'history', label: 'Watch History', icon: Clock },
    { id: 'downloads', label: 'My Downloads', icon: Download },
    { id: 'watchlist', label: 'Watchlist', icon: Bookmark },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="mx-auto max-w-[1440px] px-4 pb-24 pt-8 sm:px-6 lg:px-8">
      {/* Profile Banner */}
      <div className="flex flex-col gap-6 rounded-2xl border border-white/8 bg-[#11131A] p-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <img
            src={
              user.avatarUrl ||
              '/src/assets/images/avatar_default_viewer_1796233967689.jpg'
            }
            alt={user.displayName}
            referrerPolicy="no-referrer"
            className="h-16 w-16 rounded-2xl border border-white/10 object-cover"
          />
          <div>
            <h1 className="font-display text-2xl font-bold text-white">
              {user.displayName}
            </h1>
            <p className="mt-0.5 text-sm text-slate-400">
              {user.email} ·{' '}
              <span className={user.emailVerified ? 'text-[#38BDF8]' : 'text-amber-300'}>
                {user.emailVerified ? 'Verified Account' : 'Email Unverified'}
              </span>
              {user.role === 'admin' && (
                <>
                  {' · '}
                  <span className="font-medium text-emerald-300">Studio Admin</span>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {user.role === 'admin' && onOpenStudio && (
            <button
              type="button"
              onClick={onOpenStudio}
              className="flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#7C3AED] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#6D28D9]"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>Open Studio</span>
            </button>
          )}
          <button
            type="button"
            onClick={logout}
            className="flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-white/12 bg-[#08090D] px-4 py-2 text-sm font-medium text-slate-300 transition-colors hover:border-red-400/40 hover:text-white"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="mt-6 flex items-center gap-2 overflow-x-auto no-scrollbar border-b border-white/8 pb-3">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex min-h-[40px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#7C3AED] text-white'
                  : 'bg-[#11131A] text-slate-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Overview Tab */}
      {activeTab === 'overview' && (
        <div className="mt-8 space-y-10">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <MetricCell label="Continue Watching" value={library.continueWatching.length} />
            <MetricCell label="Watch History" value={library.watchHistory.length} />
            <MetricCell label="Watchlist" value={library.watchlist.length} />
            <MetricCell label="Downloads" value={library.downloads.length} />
          </div>

          {library.continueWatching.length > 0 && (
            <section>
              <h2 className="mb-4 font-display text-xl font-bold text-white">
                Continue Watching
              </h2>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {library.continueWatching.map((movie) => (
                  <MovieCard
                    key={movie.id}
                    movie={movie}
                    inWatchlist={watchlistIds.has(movie.id)}
                    progressSeconds={movie.progressSeconds}
                    durationSeconds={movie.durationSeconds}
                    onSelect={onSelectMovie}
                    onQuickPlay={(m) => onPlayMovie(m, movie.progressSeconds)}
                    onToggleWatchlist={toggleWatchlist}
                  />
                ))}
              </div>
            </section>
          )}

          {library.watchHistory.length > 0 && (
            <section>
              <h2 className="mb-4 font-display text-xl font-bold text-white">
                Recently Watched
              </h2>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {library.watchHistory.slice(0, 5).map((movie) => (
                  <MovieCard
                    key={movie.id}
                    movie={movie}
                    inWatchlist={watchlistIds.has(movie.id)}
                    progressSeconds={movie.progressSeconds}
                    durationSeconds={movie.durationSeconds}
                    onSelect={onSelectMovie}
                    onQuickPlay={(m) => onPlayMovie(m, movie.completed ? 0 : movie.progressSeconds)}
                    onToggleWatchlist={toggleWatchlist}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* History Tab */}
      {activeTab === 'history' && (
        <div className="mt-8">
          <h2 className="mb-4 font-display text-xl font-bold text-white">Watch History</h2>
          {library.watchHistory.length === 0 ? (
            <p className="rounded-2xl border border-white/8 bg-[#11131A] p-8 text-sm text-slate-400">
              You have not watched any films yet.
            </p>
          ) : (
            <div className="divide-y divide-white/8 rounded-2xl border border-white/8 bg-[#11131A]">
              {library.watchHistory.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <button
                      type="button"
                      onClick={() => onSelectMovie(item)}
                      className="font-display text-base font-semibold text-white hover:text-[#38BDF8]"
                    >
                      {item.title}
                    </button>
                    <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
                      {item.releaseYear} · {item.genres.join(' / ')} ·{' '}
                      {item.completed
                        ? 'Completed'
                        : `Paused at ${formatTimecode(item.progressSeconds)}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onPlayMovie(item, item.completed ? 0 : item.progressSeconds)}
                    className="min-h-[40px] rounded-xl bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6D28D9]"
                  >
                    {item.completed ? 'Watch Again' : 'Resume'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Downloads Tab */}
      {activeTab === 'downloads' && (
        <div className="mt-8">
          <h2 className="mb-4 font-display text-xl font-bold text-white">My Downloads</h2>
          {library.downloads.length === 0 ? (
            <div className="rounded-2xl border border-white/8 bg-[#11131A] p-8 text-sm text-slate-400">
              No downloaded titles yet. Open any downloadable movie page to save an offline copy.
            </div>
          ) : (
            <div className="divide-y divide-white/8 rounded-2xl border border-white/8 bg-[#11131A]">
              {library.downloads.map((dl) => (
                <div
                  key={dl.downloadId}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <button
                      type="button"
                      onClick={() => onSelectMovie(dl.movie)}
                      className="font-display text-base font-semibold text-white hover:text-[#38BDF8]"
                    >
                      {dl.movie.title}
                    </button>
                    <p className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
                      {dl.quality} · {formatBytes(dl.fileSizeBytes)} · Downloaded{' '}
                      {new Date(dl.downloadedAt).toLocaleDateString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectMovie(dl.movie)}
                    className="min-h-[40px] rounded-xl border border-white/12 bg-[#08090D] px-4 py-2 text-xs font-medium text-slate-200 hover:border-[#38BDF8]/50"
                  >
                    Open Movie
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Watchlist Tab */}
      {activeTab === 'watchlist' && (
        <div className="mt-8">
          <h2 className="mb-4 font-display text-xl font-bold text-white">Saved Movies</h2>
          {library.watchlist.length === 0 ? (
            <p className="rounded-2xl border border-white/8 bg-[#11131A] p-8 text-sm text-slate-400">
              Your saved watchlist is empty.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {library.watchlist.map((movie) => (
                <MovieCard
                  key={movie.id}
                  movie={movie}
                  inWatchlist={true}
                  onSelect={onSelectMovie}
                  onQuickPlay={(m) => onPlayMovie(m, 0)}
                  onToggleWatchlist={toggleWatchlist}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Account Settings Tab */}
      {activeTab === 'settings' && (
        <div className="mt-8 grid max-w-4xl gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-white/8 bg-[#11131A] p-6">
            <h2 className="font-display text-lg font-bold text-white">Profile Details</h2>
            {statusMsg && (
              <p className="mt-3 rounded-xl border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-3 py-2 text-xs text-sky-100">
                {statusMsg}
              </p>
            )}
            {errorMsg && (
              <p className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                {errorMsg}
              </p>
            )}

            <form onSubmit={handleSaveProfile} className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Display name
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#08090D] px-3.5 py-2.5 text-sm text-white focus:border-[#38BDF8] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[42px] rounded-xl bg-[#7C3AED] px-5 py-2 text-sm font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-50"
              >
                {busy ? 'Saving...' : 'Save Changes'}
              </button>
            </form>

            {user.emailVerified ? (
              <div className="mt-6 flex items-center gap-2 border-t border-white/8 pt-5 text-xs text-[#38BDF8]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Your email address is verified.</span>
              </div>
            ) : (
              <div className="mt-6 space-y-3 border-t border-white/8 pt-5">
                <div className="flex items-start gap-2 text-xs text-amber-200">
                  <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  <p className="leading-relaxed">
                    Your email is not verified yet. You can continue watching normally, or verify your inbox anytime (required if granted Studio admin access).
                  </p>
                </div>
                {verifyMsg && (
                  <p className="rounded-lg border border-white/10 bg-[#08090D] px-3 py-2 text-xs text-slate-200">
                    {verifyMsg}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={verifyBusy}
                    onClick={handleResendVerification}
                    className="min-h-[38px] rounded-xl border border-amber-400/35 bg-amber-400/10 px-3.5 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-400/20 disabled:opacity-50"
                  >
                    Resend Verification Email
                  </button>
                  <button
                    type="button"
                    disabled={verifyBusy}
                    onClick={handleRefreshVerification}
                    className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/12 bg-[#08090D] px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:border-[#38BDF8]/50 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${verifyBusy ? 'animate-spin' : ''}`} />
                    <span>Refresh Status</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {user.authProvider === 'email' && (
            <div className="rounded-2xl border border-white/8 bg-[#11131A] p-6">
              <h2 className="font-display text-lg font-bold text-white">Change Password</h2>
              <p className="mt-1 text-xs text-slate-400">
                Update the password used for your JaydFlix email sign-in.
              </p>

              {passwordStatus && (
                <p className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                  {passwordStatus}
                </p>
              )}
              {passwordError && (
                <p className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                  {passwordError}
                </p>
              )}

              <form onSubmit={handleUpdatePassword} className="mt-4 space-y-3.5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Current password
                  </label>
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#08090D] px-3.5 py-2.5 text-sm text-white focus:border-[#38BDF8] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    New password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#08090D] px-3.5 py-2.5 text-sm text-white focus:border-[#38BDF8] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Confirm new password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#08090D] px-3.5 py-2.5 text-sm text-white focus:border-[#38BDF8] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={passwordBusy}
                  className="min-h-[42px] rounded-xl bg-[#7C3AED] px-5 py-2 text-sm font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-50"
                >
                  {passwordBusy ? 'Updating...' : 'Update Password'}
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function MetricCell({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-white/8 bg-[#11131A] p-4">
      <p className="text-xs text-slate-400">{label}</p>
      <p className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">{value}</p>
    </div>
  );
}
