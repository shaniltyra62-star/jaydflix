import React, { useState } from 'react';
import { Bookmark, Check, Play } from 'lucide-react';
import { formatDuration, type Movie } from '../types';

interface MovieCardProps {
  movie: Movie;
  inWatchlist?: boolean;
  progressSeconds?: number;
  durationSeconds?: number;
  onSelect: (movie: Movie) => void;
  onQuickPlay?: (movie: Movie) => void;
  onToggleWatchlist?: (movieId: string) => void;
}

export function MovieCard({
  movie,
  inWatchlist = false,
  progressSeconds,
  durationSeconds,
  onSelect,
  onQuickPlay,
  onToggleWatchlist,
}: MovieCardProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const progressPct =
    progressSeconds && durationSeconds && durationSeconds > 0
      ? Math.min(100, Math.max(4, Math.round((progressSeconds / durationSeconds) * 100)))
      : null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect(movie);
    }
  };

  return (
    <article
      role="button"
      tabIndex={0}
      onClick={() => onSelect(movie)}
      onKeyDown={handleKeyDown}
      className="group relative flex flex-col rounded-xl bg-[#11131A] border border-white/8 overflow-hidden transition-transform duration-200 hover:-translate-y-1 hover:border-[#38BDF8]/40 focus-visible:outline-2 focus-visible:outline-[#38BDF8] cursor-pointer"
    >
      <div className="relative aspect-[3/4] w-full overflow-hidden bg-[#151822]">
        {movie.posterUrl && !imgFailed ? (
          <img
            src={movie.posterUrl}
            alt={movie.title}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="relative flex h-full w-full flex-col justify-end p-4">
            <img
              src="/src/assets/images/empty_shelf_reel_1796233968390.jpg"
              alt={movie.title}
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full object-cover opacity-55"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#08090D] via-[#08090D]/55 to-transparent" />
            <span className="relative font-display text-lg font-bold leading-snug text-white line-clamp-2">
              {movie.title}
            </span>
          </div>
        )}

        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08090D]/90 via-transparent to-transparent opacity-80" />

        {/* Hover quick actions */}
        <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity duration-150">
          {onToggleWatchlist && (
            <button
              type="button"
              aria-label={inWatchlist ? 'Remove from My List' : 'Save to My List'}
              onClick={(e) => {
                e.stopPropagation();
                onToggleWatchlist(movie.id);
              }}
              className={`flex h-9 w-9 items-center justify-center rounded-lg border backdrop-blur-md transition-colors ${
                inWatchlist
                  ? 'border-[#38BDF8]/60 bg-[#38BDF8]/20 text-[#38BDF8]'
                  : 'border-white/15 bg-black/65 text-white hover:border-white/40'
              }`}
            >
              {inWatchlist ? <Check className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
            </button>
          )}
          {onQuickPlay && (
            <button
              type="button"
              aria-label={`Play ${movie.title}`}
              onClick={(e) => {
                e.stopPropagation();
                onQuickPlay(movie);
              }}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#7C3AED] text-white shadow-lg transition-colors hover:bg-[#6D28D9]"
            >
              <Play className="h-4 w-4 fill-current" />
            </button>
          )}
        </div>

        {progressPct !== null && (
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/20">
            <div
              className="h-full bg-gradient-to-r from-[#7C3AED] to-[#38BDF8]"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col p-3.5">
        <h3 className="font-display text-base font-semibold leading-snug text-white line-clamp-1">
          {movie.title}
        </h3>
        {/* Zero-pill unboxed metadata */}
        <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-400 tabular-nums">
          <span>{movie.releaseYear}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{movie.genres[0] || 'Cinema'}</span>
          <span aria-hidden="true">·</span>
          <span className="whitespace-nowrap">{formatDuration(movie.durationMinutes)}</span>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-slate-400 line-clamp-2">
          {movie.description}
        </p>
      </div>
    </article>
  );
}
