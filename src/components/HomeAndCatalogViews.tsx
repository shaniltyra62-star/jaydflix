import { useMemo, useState } from 'react';
import { Bookmark, ChevronRight, Film, Info, Play, Search, SlidersHorizontal } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  JAYDFLIX_GENRES,
  formatDuration,
  type AppView,
  type CategoryItem,
  type Movie,
} from '../types';
import { MovieCard } from './MovieCard';

interface HomeAndCatalogViewsProps {
  view: 'home' | 'movies' | 'categories' | 'mylist';
  movies: Movie[];
  recommendations: Movie[];
  categories?: CategoryItem[];
  loading: boolean;
  onSelectMovie: (movie: Movie) => void;
  onPlayMovie: (movie: Movie, resumeSeconds?: number) => void;
  onNavigate: (view: AppView) => void;
  onRequireAuth: () => void;
}

export function HomeAndCatalogViews({
  view,
  movies,
  recommendations,
  categories,
  loading,
  onSelectMovie,
  onPlayMovie,
  onNavigate,
  onRequireAuth,
}: HomeAndCatalogViewsProps) {
  const { user, library, watchlistIds, toggleWatchlist } = useAuth();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGenre, setSelectedGenre] = useState<string>('All');
  const [selectedYear, setSelectedYear] = useState<string>('All');
  const [sortBy, setSortBy] = useState<'newest' | 'popular' | 'year'>('newest');

  const genreNames = useMemo(() => {
    if (categories && categories.length > 0) {
      return categories.map((c) => c.name);
    }
    return [...JAYDFLIX_GENRES];
  }, [categories]);

  const handleToggleWatchlist = async (movieId: string) => {
    if (!user) {
      onRequireAuth();
      return;
    }
    try {
      await toggleWatchlist(movieId);
    } catch {
      // ignore
    }
  };

  const availableYears = useMemo(() => {
    const years = Array.from(new Set(movies.map((m) => m.releaseYear))).sort((a, b) => b - a);
    return years;
  }, [movies]);

  const filteredMovies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return movies
      .filter((m) => {
        if (selectedGenre !== 'All' && !m.genres.includes(selectedGenre)) {
          return false;
        }
        if (selectedYear !== 'All' && String(m.releaseYear) !== selectedYear) {
          return false;
        }
        if (q) {
          const matchesTitle = m.title.toLowerCase().includes(q);
          const matchesDesc = m.description.toLowerCase().includes(q);
          const matchesYear = String(m.releaseYear).includes(q);
          const matchesGenre = m.genres.some((g) => g.toLowerCase().includes(q));
          if (!matchesTitle && !matchesDesc && !matchesYear && !matchesGenre) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'popular') return b.viewCount - a.viewCount;
        if (sortBy === 'year') return b.releaseYear - a.releaseYear;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [movies, searchQuery, selectedGenre, selectedYear, sortBy]);

  const heroMovie = useMemo(() => {
    if (movies.length === 0) return null;
    return movies.find((m) => m.isFeatured) || movies[0];
  }, [movies]);

  const featuredMovies = useMemo(
    () => movies.filter((m) => m.isFeatured),
    [movies]
  );

  const recentMovies = useMemo(
    () =>
      [...movies].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
    [movies]
  );

  const popularMovies = useMemo(
    () => [...movies].sort((a, b) => b.viewCount - a.viewCount),
    [movies]
  );

  const hasActiveSearchOrFilter =
    searchQuery.trim() !== '' || selectedGenre !== 'All' || selectedYear !== 'All';

  // MY LIST VIEW
  if (view === 'mylist') {
    return (
      <div className="mx-auto max-w-[1440px] px-4 pb-24 pt-8 sm:px-6 lg:px-8">
        <div className="border-b border-white/8 pb-6">
          <p className="text-xs font-medium text-[#38BDF8]">Personal Library</p>
          <h1 className="mt-1 font-display text-3xl font-bold text-white">My List</h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Films saved for your next viewing session.
          </p>
        </div>

        {!user ? (
          <div className="mt-12 rounded-2xl border border-white/10 bg-[#11131A] p-10 text-center">
            <Bookmark className="mx-auto h-8 w-8 text-[#38BDF8]" />
            <h2 className="mt-4 font-display text-xl font-semibold text-white">
              Sign in to access your Watchlist
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Save movies, resume playback across devices, and manage offline downloads.
            </p>
            <button
              type="button"
              onClick={onRequireAuth}
              className="mt-6 min-h-[44px] rounded-xl bg-[#7C3AED] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#6D28D9]"
            >
              Sign In
            </button>
          </div>
        ) : library.watchlist.length === 0 ? (
          <div className="mt-12 rounded-2xl border border-white/10 bg-[#11131A] p-10 text-center">
            <Film className="mx-auto h-8 w-8 text-slate-500" />
            <h2 className="mt-4 font-display text-xl font-semibold text-white">
              Your watchlist is empty
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Browse the catalog and bookmark titles you want to watch later.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('movies')}
              className="mt-6 min-h-[44px] rounded-xl bg-[#7C3AED] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#6D28D9]"
            >
              Browse Movies
            </button>
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {library.watchlist.map((movie) => (
              <MovieCard
                key={movie.id}
                movie={movie}
                inWatchlist={true}
                onSelect={onSelectMovie}
                onQuickPlay={(m) => onPlayMovie(m, 0)}
                onToggleWatchlist={handleToggleWatchlist}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  // CATEGORIES VIEW
  if (view === 'categories') {
    return (
      <div className="mx-auto max-w-[1440px] px-4 pb-24 pt-8 sm:px-6 lg:px-8">
        <div className="border-b border-white/8 pb-6">
          <p className="text-xs font-medium text-[#38BDF8]">Curated Genres</p>
          <h1 className="mt-1 font-display text-3xl font-bold text-white">Categories</h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Explore JaydFlix cinema across {genreNames.length} distinct genres.
          </p>
        </div>

        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {genreNames.map((genre) => {
            const count = movies.filter((m) => m.genres.includes(genre)).length;
            return (
              <button
                key={genre}
                type="button"
                onClick={() => {
                  setSelectedGenre(genre);
                  onNavigate('movies');
                }}
                className="group flex min-h-[104px] items-center justify-between rounded-2xl border border-white/8 bg-[#11131A] p-6 text-left transition-colors hover:border-[#38BDF8]/50 hover:bg-[#151822]"
              >
                <div>
                  <h2 className="font-display text-xl font-bold text-white group-hover:text-[#38BDF8] transition-colors">
                    {genre}
                  </h2>
                  <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
                    {count} {count === 1 ? 'title' : 'titles'} available
                  </p>
                </div>
                <ChevronRight className="h-5 w-5 text-slate-500 transition-transform group-hover:translate-x-1 group-hover:text-[#38BDF8]" />
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="pb-24">
      {/* HOME HERO BANNER */}
      {view === 'home' && !hasActiveSearchOrFilter && (
        <section className="relative overflow-hidden border-b border-white/8 bg-[#08090D]">
          {heroMovie ? (
            <div className="relative mx-auto max-w-[1440px] px-4 py-14 sm:px-6 sm:py-20 lg:px-8 lg:py-24">
              {heroMovie.posterUrl && (
                <img
                  src={heroMovie.posterUrl}
                  alt={heroMovie.title}
                  referrerPolicy="no-referrer"
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-30"
                />
              )}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#08090D] via-[#08090D]/85 to-[#08090D]/30" />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08090D] via-transparent to-[#08090D]/60" />

              <div className="relative max-w-2xl">
                <p className="text-xs font-medium text-[#38BDF8]">
                  Featured Premiere · {heroMovie.releaseYear} · {heroMovie.genres.join(' / ')} ·{' '}
                  {formatDuration(heroMovie.durationMinutes)}
                </p>
                <h1
                  className="mt-3 font-display text-4xl font-bold tracking-tight text-white sm:text-6xl"
                  style={{ textWrap: 'balance' }}
                >
                  {heroMovie.title}
                </h1>
                <p className="mt-4 text-base leading-relaxed text-slate-300 line-clamp-3">
                  {heroMovie.description}
                </p>
                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onPlayMovie(heroMovie, 0)}
                    className="flex min-h-[46px] items-center gap-2.5 rounded-xl bg-[#7C3AED] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#6D28D9]"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span>Watch Now</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectMovie(heroMovie)}
                    className="flex min-h-[46px] items-center gap-2 rounded-xl border border-white/15 bg-[#151822]/90 px-5 py-3 text-sm font-medium text-white hover:border-[#38BDF8]/50"
                  >
                    <Info className="h-4 w-4 text-[#38BDF8]" />
                    <span>Movie Details</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="relative mx-auto max-w-[1440px] px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
              <img
                src="/src/assets/images/hero_cinema_premiere_1796233969288.jpg"
                alt="JaydFlix private screening theater"
                referrerPolicy="no-referrer"
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-60"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#08090D] via-[#08090D]/80 to-[#08090D]/35" />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08090D] via-transparent to-[#08090D]/50" />

              <div className="relative max-w-2xl">
                <p className="text-xs font-medium text-[#38BDF8]">
                  Watch. Discover. Enjoy.
                </p>
                <h1
                  className="mt-3 font-display text-4xl font-bold tracking-tight text-white sm:text-6xl"
                  style={{ textWrap: 'balance' }}
                >
                  Free cinema curated for uninterrupted viewing.
                </h1>
                <p className="mt-4 text-base leading-relaxed text-slate-300">
                  Stream high-definition films online with resume-watching memory or download authorized releases for offline viewing—always free, with no subscriptions.
                </p>
                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onNavigate('categories')}
                    className="min-h-[46px] rounded-xl bg-[#7C3AED] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#6D28D9]"
                  >
                    Explore Categories
                  </button>
                  {!user && (
                    <button
                      type="button"
                      onClick={onRequireAuth}
                      className="min-h-[46px] rounded-xl border border-white/15 bg-[#151822]/85 px-5 py-3 text-sm font-medium text-white hover:border-[#38BDF8]/50"
                    >
                      Create Free Account
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* UNIFIED SEARCH & FILTER BAR */}
      <section className="mx-auto max-w-[1440px] px-4 pt-6 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 rounded-2xl border border-white/8 bg-[#11131A] p-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by movie title, genre, or release year..."
                aria-label="Search movies"
                className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#08090D] pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-[#38BDF8] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#38BDF8]" />
                <select
                  aria-label="Filter by release year"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(e.target.value)}
                  className="min-h-[42px] rounded-xl border border-white/10 bg-[#08090D] px-3 text-xs font-medium text-slate-200 focus:border-[#38BDF8] focus:outline-none tabular-nums"
                >
                  <option value="All">All Years</option>
                  {availableYears.map((yr) => (
                    <option key={yr} value={String(yr)}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>

              <select
                aria-label="Sort movies"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'newest' | 'popular' | 'year')}
                className="min-h-[42px] rounded-xl border border-white/10 bg-[#08090D] px-3 text-xs font-medium text-slate-200 focus:border-[#38BDF8] focus:outline-none"
              >
                <option value="newest">Sort: Newest</option>
                <option value="popular">Sort: Popularity</option>
                <option value="year">Sort: Release Year</option>
              </select>
            </div>
          </div>

          {/* Interactive Genre Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
            {['All', ...genreNames].map((genre) => {
              const active = selectedGenre === genre;
              return (
                <button
                  key={genre}
                  type="button"
                  onClick={() => setSelectedGenre(genre)}
                  className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#7C3AED] text-white'
                      : 'bg-[#08090D] text-slate-400 hover:bg-white/5 hover:text-slate-200'
                  }`}
                >
                  {genre}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* CONTENT BODY */}
      <div className="mx-auto max-w-[1440px] px-4 pt-8 sm:px-6 lg:px-8">
        {loading ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                className="aspect-[3/4] animate-pulse rounded-xl bg-[#11131A]"
              />
            ))}
          </div>
        ) : movies.length === 0 ? (
          <div className="rounded-2xl border border-white/8 bg-[#11131A] p-8 sm:p-12">
            <div className="grid gap-8 lg:grid-cols-[1fr_240px] lg:items-center">
              <div>
                <p className="text-xs font-medium text-[#38BDF8]">Catalog Ready</p>
                <h2 className="mt-2 font-display text-2xl font-bold text-white">
                  No films have been published yet.
                </h2>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-400">
                  JaydFlix begins with a clean catalog awaiting its opening releases. Once platform curators publish films, featured premieres, genre collections, and downloadable editions will appear here automatically.
                </p>
                {user?.role === 'admin' && (
                  <button
                    type="button"
                    onClick={() => onNavigate('admin')}
                    className="mt-5 min-h-[44px] rounded-xl bg-[#7C3AED] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#6D28D9]"
                  >
                    Publish First Film
                  </button>
                )}
              </div>
              <div className="hidden lg:block overflow-hidden rounded-xl border border-white/10">
                <img
                  src="/src/assets/images/empty_shelf_reel_1796233968390.jpg"
                  alt="Cinema film reel"
                  referrerPolicy="no-referrer"
                  className="aspect-[3/4] w-full object-cover"
                />
              </div>
            </div>
          </div>
        ) : view === 'movies' || hasActiveSearchOrFilter ? (
          <section>
            <div className="mb-5 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-white">
                {hasActiveSearchOrFilter
                  ? `Matching Titles (${filteredMovies.length})`
                  : `All Movies (${filteredMovies.length})`}
              </h2>
              {hasActiveSearchOrFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedGenre('All');
                    setSelectedYear('All');
                  }}
                  className="text-xs font-medium text-[#38BDF8] hover:underline"
                >
                  Reset filters
                </button>
              )}
            </div>

            {filteredMovies.length === 0 ? (
              <div className="rounded-2xl border border-white/8 bg-[#11131A] p-12 text-center">
                <p className="font-display text-lg font-semibold text-white">
                  No titles match your current filters
                </p>
                <p className="mt-1.5 text-sm text-slate-400">
                  Try clearing your search query or switching to another genre.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {filteredMovies.map((movie) => (
                  <MovieCard
                    key={movie.id}
                    movie={movie}
                    inWatchlist={watchlistIds.has(movie.id)}
                    onSelect={onSelectMovie}
                    onQuickPlay={(m) => onPlayMovie(m, 0)}
                    onToggleWatchlist={handleToggleWatchlist}
                  />
                ))}
              </div>
            )}
          </section>
        ) : (
          <div className="space-y-12">
            {/* Continue Watching */}
            {user && library.continueWatching.length > 0 && (
              <MovieShelf
                title="Continue Watching"
                movies={library.continueWatching}
                watchlistIds={watchlistIds}
                onSelect={onSelectMovie}
                onQuickPlay={(m) => {
                  const found = library.continueWatching.find((c) => c.id === m.id);
                  onPlayMovie(m, found?.progressSeconds || 0);
                }}
                onToggleWatchlist={handleToggleWatchlist}
              />
            )}

            {/* Recommended Based on History */}
            {recommendations.length > 0 && (
              <MovieShelf
                title={user && library.watchHistory.length > 0 ? 'Recommended For You' : 'Curated Picks'}
                movies={recommendations}
                watchlistIds={watchlistIds}
                onSelect={onSelectMovie}
                onQuickPlay={(m) => onPlayMovie(m, 0)}
                onToggleWatchlist={handleToggleWatchlist}
              />
            )}

            {featuredMovies.length > 0 && (
              <MovieShelf
                title="Featured & Trending"
                movies={featuredMovies}
                watchlistIds={watchlistIds}
                onSelect={onSelectMovie}
                onQuickPlay={(m) => onPlayMovie(m, 0)}
                onToggleWatchlist={handleToggleWatchlist}
              />
            )}

            <MovieShelf
              title="Recently Added"
              movies={recentMovies.slice(0, 12)}
              watchlistIds={watchlistIds}
              onSelect={onSelectMovie}
              onQuickPlay={(m) => onPlayMovie(m, 0)}
              onToggleWatchlist={handleToggleWatchlist}
            />

            <MovieShelf
              title="Popular Movies"
              movies={popularMovies.slice(0, 12)}
              watchlistIds={watchlistIds}
              onSelect={onSelectMovie}
              onQuickPlay={(m) => onPlayMovie(m, 0)}
              onToggleWatchlist={handleToggleWatchlist}
            />

            {/* Genre Shelves */}
            {genreNames.map((genre) => {
              const genreMovies = movies.filter((m) => m.genres.includes(genre));
              if (genreMovies.length === 0) return null;
              return (
                <MovieShelf
                  key={genre}
                  title={`${genre} Movies`}
                  movies={genreMovies}
                  watchlistIds={watchlistIds}
                  onSelect={onSelectMovie}
                  onQuickPlay={(m) => onPlayMovie(m, 0)}
                  onToggleWatchlist={handleToggleWatchlist}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function MovieShelf({
  title,
  movies,
  watchlistIds,
  onSelect,
  onQuickPlay,
  onToggleWatchlist,
}: {
  title: string;
  movies: Array<Movie & { progressSeconds?: number; durationSeconds?: number }>;
  watchlistIds: Set<string>;
  onSelect: (movie: Movie) => void;
  onQuickPlay: (movie: Movie) => void;
  onToggleWatchlist: (movieId: string) => void;
}) {
  return (
    <section>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-display text-xl font-bold text-white">{title}</h2>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {movies.map((movie) => (
          <MovieCard
            key={movie.id}
            movie={movie}
            inWatchlist={watchlistIds.has(movie.id)}
            progressSeconds={movie.progressSeconds}
            durationSeconds={movie.durationSeconds}
            onSelect={onSelect}
            onQuickPlay={onQuickPlay}
            onToggleWatchlist={onToggleWatchlist}
          />
        ))}
      </div>
    </section>
  );
}
