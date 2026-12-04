import { useCallback, useEffect, useMemo, useState } from 'react';
import { MailWarning, RefreshCw, X } from 'lucide-react';
import { AdminDashboardView } from './components/AdminDashboardView';
import { AuthModal } from './components/AuthModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomeAndCatalogViews } from './components/HomeAndCatalogViews';
import { MovieDetailView } from './components/MovieDetailView';
import { Navbar } from './components/Navbar';
import { UserDashboardView } from './components/UserDashboardView';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { AuthProvider, useAuth } from './context/AuthContext';
import {
  computeRecommendations,
  fetchCategories,
  getDefaultCategories,
  subscribePublishedMovies,
} from './lib/cinevaFirebase';
import { auth, firebaseConfigStatus } from './lib/firebase';
import type { AppView, CategoryItem, Movie } from './types';

function JaydFlixAppShell() {
  const {
    user,
    library,
    setCatalogMovies,
    refreshLibrary,
    refreshSession,
    resendVerificationEmail,
  } = useAuth();

  const [view, setView] = useState<AppView>(() =>
    window.location.pathname.startsWith('/admin') ? 'admin' : 'home'
  );
  const [selectedMovieId, setSelectedMovieId] = useState<string | null>(null);
  const [playingSession, setPlayingSession] = useState<{
    movie: Movie;
    resumeSeconds: number;
  } | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [movies, setMovies] = useState<Movie[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>(() => getDefaultCategories());
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  const [dismissedVerifyForUid, setDismissedVerifyForUid] = useState<string | null>(null);
  const [verifyBannerBusy, setVerifyBannerBusy] = useState(false);
  const [verifyBannerNote, setVerifyBannerNote] = useState<string | null>(null);

  const loadCategories = useCallback(async () => {
    try {
      const list = await fetchCategories();
      setCategories(list);
    } catch {
      setCategories(getDefaultCategories());
    }
  }, []);

  useEffect(() => {
    setLoadingCatalog(true);
    loadCategories();

    const unsubscribe = subscribePublishedMovies(
      (list) => {
        setMovies(list);
        setCatalogMovies(list);
        setLoadingCatalog(false);
      },
      () => {
        setMovies([]);
        setLoadingCatalog(false);
      }
    );

    return () => unsubscribe();
  }, [loadCategories, setCatalogMovies]);

  const recommendations = useMemo(
    () => computeRecommendations(movies, library.watchHistory),
    [movies, library.watchHistory]
  );

  const handleCatalogChanged = useCallback(() => {
    loadCategories();
    refreshLibrary().catch(() => {});
  }, [loadCategories, refreshLibrary]);

  useEffect(() => {
    const onPopState = () => {
      if (window.location.pathname.startsWith('/admin')) {
        setView('admin');
      } else if (view === 'admin') {
        setView('home');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [view]);

  const navigateTo = (nextView: AppView) => {
    setView(nextView);
    if (nextView === 'admin') {
      if (!window.location.pathname.startsWith('/admin')) {
        window.history.pushState({}, '', '/admin');
      }
    } else if (window.location.pathname.startsWith('/admin')) {
      window.history.pushState({}, '', '/');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectMovie = (movie: Movie) => {
    setSelectedMovieId(movie.id);
    setView('movie-detail');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePlayMovie = (movie: Movie, resumeSeconds = 0) => {
    setPlayingSession({ movie, resumeSeconds });
  };

  const handleBannerResend = async () => {
    setVerifyBannerBusy(true);
    setVerifyBannerNote(null);
    try {
      await resendVerificationEmail();
      setVerifyBannerNote('Verification email sent. Check your inbox.');
    } catch (err: any) {
      setVerifyBannerNote(err?.message || 'Unable to send verification email.');
    } finally {
      setVerifyBannerBusy(false);
    }
  };

  const handleBannerRefresh = async () => {
    setVerifyBannerBusy(true);
    setVerifyBannerNote(null);
    try {
      await refreshSession();
      if (!auth.currentUser?.emailVerified) {
        setVerifyBannerNote('Still unverified — open the link in your inbox first.');
      }
    } finally {
      setVerifyBannerBusy(false);
    }
  };

  if (!firebaseConfigStatus.valid) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#08090D] p-6 text-[#F8FAFC]">
        <div className="w-full max-w-lg rounded-2xl border border-amber-500/30 bg-[#11131A] p-7 shadow-2xl">
          <p className="text-xs font-semibold text-[#38BDF8]">JaydFlix Configuration</p>
          <h1 className="mt-2 font-display text-2xl font-bold text-white">
            Firebase Environment Setup Required
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">
            {firebaseConfigStatus.message}
          </p>
          <p className="mt-3 text-xs leading-relaxed text-slate-400">
            Add your Firebase Web App credentials in Vercel Project Settings → Environment Variables and redeploy.
          </p>
        </div>
      </div>
    );
  }

  if (view === 'admin') {
    return (
      <AdminDashboardView
        onExitAdmin={() => navigateTo('home')}
        onCatalogChanged={handleCatalogChanged}
      />
    );
  }

  const showVerifyBanner =
    Boolean(user) &&
    !user?.emailVerified &&
    dismissedVerifyForUid !== user?.uid;

  return (
    <div className="min-h-screen bg-[#08090D] text-[#F8FAFC] flex flex-col">
      <Navbar
        activeView={view}
        onNavigate={navigateTo}
        onOpenAuth={() => setAuthModalOpen(true)}
      />

      {showVerifyBanner && user && (
        <div className="border-b border-amber-500/20 bg-amber-500/10">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs sm:px-6 lg:px-8">
            <div className="flex items-center gap-2.5 text-amber-100">
              <MailWarning className="h-4 w-4 shrink-0 text-amber-300" />
              <span>
                Verify <span className="font-semibold text-white">{user.email}</span> to secure your account.
                {verifyBannerNote && (
                  <span className="ml-2 text-amber-200/90">— {verifyBannerNote}</span>
                )}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={verifyBannerBusy}
                onClick={handleBannerResend}
                className="min-h-[30px] rounded-lg border border-amber-400/35 bg-amber-400/15 px-3 py-1 font-semibold text-amber-100 hover:bg-amber-400/25 disabled:opacity-50 whitespace-nowrap"
              >
                Resend Email
              </button>
              <button
                type="button"
                disabled={verifyBannerBusy}
                onClick={handleBannerRefresh}
                className="flex min-h-[30px] items-center gap-1 rounded-lg border border-white/15 bg-[#08090D]/70 px-3 py-1 font-medium text-slate-200 hover:text-white disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`h-3 w-3 ${verifyBannerBusy ? 'animate-spin' : ''}`} />
                <span>I&apos;ve Verified</span>
              </button>
              <button
                type="button"
                onClick={() => setDismissedVerifyForUid(user.uid)}
                aria-label="Dismiss verification reminder"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-amber-200/80 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1">
        {view === 'movie-detail' && selectedMovieId !== null ? (
          <MovieDetailView
            movieId={selectedMovieId}
            allMovies={movies}
            onBack={() => navigateTo('home')}
            onSelectMovie={handleSelectMovie}
            onPlayMovie={handlePlayMovie}
            onRequireAuth={() => setAuthModalOpen(true)}
          />
        ) : view === 'profile' || view === 'downloads' ? (
          <UserDashboardView
            key={view}
            initialSection={view === 'downloads' ? 'downloads' : 'overview'}
            onSelectMovie={handleSelectMovie}
            onPlayMovie={handlePlayMovie}
            onRequireAuth={() => setAuthModalOpen(true)}
            onOpenStudio={user?.role === 'admin' ? () => navigateTo('admin') : undefined}
          />
        ) : (
          <HomeAndCatalogViews
            view={
              view === 'movies' || view === 'categories' || view === 'mylist'
                ? view
                : 'home'
            }
            movies={movies}
            recommendations={recommendations}
            categories={categories}
            loading={loadingCatalog}
            onSelectMovie={handleSelectMovie}
            onPlayMovie={handlePlayMovie}
            onNavigate={navigateTo}
            onRequireAuth={() => setAuthModalOpen(true)}
          />
        )}
      </main>

      {/* Clean Editorial Footer (no telemetry tickers, no admin exposure) */}
      <footer className="hidden md:block border-t border-white/8 bg-[#08090D] py-8">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between px-4 sm:px-6 lg:px-8 text-xs text-slate-500">
          <div className="flex items-center gap-3">
            <span className="font-display font-bold text-slate-300">JaydFlix</span>
            <span aria-hidden="true">·</span>
            <span>Watch. Discover. Enjoy.</span>
          </div>
          <p>Free streaming and authorized offline viewing.</p>
        </div>
      </footer>

      {playingSession && (
        <VideoPlayerModal
          movie={playingSession.movie}
          initialProgressSeconds={playingSession.resumeSeconds}
          onClose={() => setPlayingSession(null)}
        />
      )}

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <JaydFlixAppShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
