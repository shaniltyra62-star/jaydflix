import { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  ArrowLeft,
  Bookmark,
  Check,
  Download,
  ExternalLink,
  Film,
  Play,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  fetchPublishedMovieDetail,
  recordAuthorizedDownloadInFirestore,
  slugifyText,
} from '../lib/cinevaFirebase';
import { auth } from '../lib/firebase';
import { resolveMediaSource } from '../lib/mediaSource';
import { formatBytes, formatDuration, type Movie } from '../types';
import { MovieCard } from './MovieCard';

interface MovieDetailViewProps {
  movieId: string;
  allMovies: Movie[];
  onBack: () => void;
  onSelectMovie: (movie: Movie) => void;
  onPlayMovie: (movie: Movie, resumeSeconds?: number) => void;
  onRequireAuth: () => void;
}

export function MovieDetailView({
  movieId,
  allMovies,
  onBack,
  onSelectMovie,
  onPlayMovie,
  onRequireAuth,
}: MovieDetailViewProps) {
  const { user, library, watchlistIds, toggleWatchlist, refreshLibrary } = useAuth();
  const [movie, setMovie] = useState<Movie | null>(null);
  const [related, setRelated] = useState<Movie[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showTrailer, setShowTrailer] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);

  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [downloadMessage, setDownloadMessage] = useState<string | null>(null);
  const trailerVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setShowTrailer(false);
    setPosterFailed(false);
    setDownloadMessage(null);
    setDownloadProgress(null);

    fetchPublishedMovieDetail(movieId, allMovies)
      .then((data) => {
        if (cancelled) return;
        setMovie(data.movie);
        setRelated(data.related || []);
        if (!data.movie) {
          setError('This title could not be found.');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err?.message || 'Unable to load movie details.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [movieId, allMovies]);

  const resolvedTrailer = useMemo(
    () => (movie?.trailerUrl ? resolveMediaSource(movie.trailerUrl) : null),
    [movie?.trailerUrl]
  );

  useEffect(() => {
    const video = trailerVideoRef.current;
    if (!showTrailer || !video || !resolvedTrailer || resolvedTrailer.kind !== 'hls') {
      return;
    }
    if (Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true });
      hls.loadSource(resolvedTrailer.playbackUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        video.play().catch(() => {});
      });
      return () => hls.destroy();
    }
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = resolvedTrailer.playbackUrl;
    }
  }, [showTrailer, resolvedTrailer]);

  const watchProgress = useMemo(() => {
    return library.watchHistory.find((h) => h.id === movieId) || null;
  }, [library.watchHistory, movieId]);

  const handleToggleWatchlist = async (targetId: string) => {
    if (!user) {
      onRequireAuth();
      return;
    }
    try {
      await toggleWatchlist(targetId);
    } catch {
      // ignore
    }
  };

  const handleDownload = async () => {
    if (!movie) return;
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!movie.isDownloadable || !movie.streamUrl) return;

    const resolvedStream = resolveMediaSource(movie.streamUrl);
    setDownloading(true);
    setDownloadProgress(0);
    setDownloadMessage('Verifying authorized stream...');

    const safeFileName = `${slugifyText(movie.title, 60)}-${movie.quality || '1080p'}.mp4`;

    try {
      let targetDownloadUrl = resolvedStream.playbackUrl || movie.streamUrl;

      // Convert Google Drive preview links to Drive direct download links
      if (resolvedStream.providerName === 'Google Drive') {
        const driveIdMatch = /\/file\/d\/([a-zA-Z0-9_-]+)/.exec(resolvedStream.playbackUrl);
        if (driveIdMatch?.[1]) {
          targetDownloadUrl = `https://drive.google.com/uc?export=download&id=${driveIdMatch[1]}`;
        }
      } else if (!resolvedStream.downloadableDirectly) {
        const anchor = document.createElement('a');
        anchor.href = resolvedStream.externalOpenUrl || movie.streamUrl;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setDownloadProgress(100);
        setDownloadMessage(
          `Opened ${resolvedStream.providerName} source in a new tab.`
        );
        await recordAuthorizedDownloadInFirestore(user.uid, movie);
        await refreshLibrary();
        return;
      }

      const accessToken = auth.currentUser
        ? await auth.currentUser.getIdToken().catch(() => null)
        : null;

      if (accessToken) {
        try {
          const verifyRes = await fetch('/api/stream', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({
              movieId: movie.id,
              streamUrl: targetDownloadUrl,
              action: 'download',
            }),
          });
          if (verifyRes.ok) {
            const verified = await verifyRes.json();
            if (verified?.streamUrl) {
              targetDownloadUrl = verified.streamUrl;
            }
          } else if (
            verifyRes.status === 400 ||
            verifyRes.status === 401 ||
            verifyRes.status === 403 ||
            verifyRes.status === 404
          ) {
            const errBody = await verifyRes.json().catch(() => null);
            throw new Error(errBody?.error || 'Download not permitted for this title.');
          }
        } catch (verifyErr: any) {
          if (
            verifyErr?.message &&
            (verifyErr.message.includes('Download') ||
              verifyErr.message.includes('Authentication') ||
              verifyErr.message.includes('published') ||
              verifyErr.message.includes('Movie') ||
              verifyErr.message.includes('permitted'))
          ) {
            throw verifyErr;
          }
          // Fall back to direct verified streamUrl only if /api/stream endpoint is unreachable
        }
      }

      setDownloadMessage('Preparing secure download...');

      let savedViaBlob = false;
      try {
        const response = await fetch(targetDownloadUrl);
        if (response.ok) {
          const contentLengthHeader = response.headers.get('content-length');
          const totalBytes = contentLengthHeader
            ? parseInt(contentLengthHeader, 10)
            : movie.fileSizeBytes;

          if (response.body) {
            const reader = response.body.getReader();
            const chunks: Uint8Array[] = [];
            let received = 0;

            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) {
                chunks.push(value);
                received += value.length;
                if (totalBytes > 0) {
                  setDownloadProgress(
                    Math.min(100, Math.round((received / totalBytes) * 100))
                  );
                }
              }
            }

            const blob = new Blob(chunks as BlobPart[]);
            const objectUrl = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = objectUrl;
            anchor.download = safeFileName;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(objectUrl);

            setDownloadProgress(100);
            setDownloadMessage(`Saved ${safeFileName}`);
            savedViaBlob = true;
          }
        }
      } catch {
        // Fallback below if external CDN restricts CORS streaming
      }

      if (!savedViaBlob) {
        const anchor = document.createElement('a');
        anchor.href = targetDownloadUrl;
        anchor.download = safeFileName;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setDownloadProgress(100);
        setDownloadMessage(`Download started for ${safeFileName}`);
      }

      await recordAuthorizedDownloadInFirestore(user.uid, movie);
      await refreshLibrary();
    } catch (err: any) {
      setDownloadMessage(err?.message || 'Unable to download this title.');
      setDownloadProgress(null);
    } finally {
      setDownloading(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8">
        <div className="h-8 w-28 animate-pulse rounded-lg bg-white/10" />
        <div className="mt-8 grid gap-8 lg:grid-cols-[320px_1fr]">
          <div className="aspect-[3/4] animate-pulse rounded-2xl bg-white/10" />
          <div className="space-y-4">
            <div className="h-10 w-2/3 animate-pulse rounded-lg bg-white/10" />
            <div className="h-5 w-1/3 animate-pulse rounded-lg bg-white/10" />
            <div className="h-28 w-full animate-pulse rounded-xl bg-white/10" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !movie) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <h2 className="font-display text-2xl font-bold text-white">Movie Unavailable</h2>
        <p className="mt-2 text-sm text-slate-400">
          {error || 'This title could not be found.'}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-6 min-h-[44px] rounded-xl bg-[#7C3AED] px-5 py-2.5 text-sm font-semibold text-white"
        >
          Back to Catalog
        </button>
      </div>
    );
  }

  const inWatchlist = watchlistIds.has(movie.id);
  const resumeTime =
    watchProgress && !watchProgress.completed ? watchProgress.progressSeconds : 0;

  return (
    <div className="mx-auto max-w-[1440px] px-4 pb-24 pt-6 sm:px-6 lg:px-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex min-h-[40px] items-center gap-2 rounded-lg text-sm font-medium text-slate-300 transition-colors hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Back</span>
      </button>

      <div className="mt-6 grid gap-8 lg:grid-cols-[300px_1fr] lg:items-start">
        {/* Movie Poster */}
        <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#11131A]">
          <div className="aspect-[3/4] w-full">
            {movie.posterUrl && !posterFailed ? (
              <img
                src={movie.posterUrl}
                alt={movie.title}
                referrerPolicy="no-referrer"
                onError={() => setPosterFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="relative flex h-full w-full items-end p-6">
                <img
                  src="/src/assets/images/empty_shelf_reel_1796233968390.jpg"
                  alt={movie.title}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full object-cover opacity-50"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#08090D] via-[#08090D]/50 to-transparent" />
                <span className="relative font-display text-2xl font-bold text-white">
                  {movie.title}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Movie Metadata & Actions */}
        <div className="min-w-0">
          <h1
            className="font-display text-3xl font-bold tracking-tight text-white sm:text-5xl"
            style={{ textWrap: 'balance' }}
          >
            {movie.title}
          </h1>

          {/* Unboxed clean metadata */}
          <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-slate-300 tabular-nums">
            <span>{movie.releaseYear}</span>
            <span aria-hidden="true">·</span>
            <span>{movie.genres.join(' / ')}</span>
            <span aria-hidden="true">·</span>
            <span>{formatDuration(movie.durationMinutes)}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[#38BDF8]">{movie.quality}</span>
            {movie.fileSizeBytes > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-400">
                  {formatBytes(movie.fileSizeBytes)}
                </span>
              </>
            )}
          </div>

          <p className="mt-5 max-w-3xl text-base leading-relaxed text-slate-300">
            {movie.description}
          </p>

          {/* Primary Actions */}
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onPlayMovie(movie, resumeTime)}
              className="flex min-h-[46px] items-center gap-2.5 rounded-xl bg-[#7C3AED] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#6D28D9]"
            >
              <Play className="h-4 w-4 fill-current" />
              <span>{resumeTime > 15 ? 'Resume Watching' : 'Watch Now'}</span>
            </button>

            {movie.trailerUrl && (
              <button
                type="button"
                onClick={() => setShowTrailer((prev) => !prev)}
                className="flex min-h-[46px] items-center gap-2 rounded-xl border border-white/15 bg-[#151822] px-5 py-3 text-sm font-medium text-white transition-colors hover:border-[#38BDF8]/50 hover:bg-[#1C202E]"
              >
                <Film className="h-4 w-4 text-[#38BDF8]" />
                <span>{showTrailer ? 'Hide Trailer' : 'Watch Trailer'}</span>
              </button>
            )}

            {movie.isDownloadable && (
              <button
                type="button"
                disabled={downloading}
                onClick={handleDownload}
                className="flex min-h-[46px] items-center gap-2 rounded-xl border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-5 py-3 text-sm font-semibold text-[#38BDF8] transition-colors hover:bg-[#38BDF8]/20 disabled:opacity-60"
              >
                <Download className="h-4 w-4" />
                <span>
                  {downloading
                    ? `Downloading${downloadProgress !== null ? ` (${downloadProgress}%)` : '...'}`
                    : `Download (${movie.quality}${movie.fileSizeBytes > 0 ? ` · ${formatBytes(movie.fileSizeBytes)}` : ''})`}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleToggleWatchlist(movie.id)}
              className={`flex min-h-[46px] items-center gap-2 rounded-xl border px-5 py-3 text-sm font-medium transition-colors ${
                inWatchlist
                  ? 'border-[#38BDF8]/50 bg-[#38BDF8]/15 text-[#38BDF8]'
                  : 'border-white/12 bg-[#151822] text-slate-200 hover:border-white/30'
              }`}
            >
              {inWatchlist ? <Check className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
              <span>{inWatchlist ? 'In My List' : 'Add to My List'}</span>
            </button>
          </div>

          {/* Download Progress Bar */}
          {(downloadProgress !== null || downloadMessage) && (
            <div className="mt-5 max-w-md rounded-xl border border-white/10 bg-[#11131A] p-4">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>{downloadMessage}</span>
                {downloadProgress !== null && (
                  <span className="font-mono text-[#38BDF8] tabular-nums">
                    {downloadProgress}%
                  </span>
                )}
              </div>
              {downloadProgress !== null && (
                <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full bg-gradient-to-r from-[#7C3AED] to-[#38BDF8] transition-all duration-150"
                    style={{ width: `${downloadProgress}%` }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Trailer Player */}
          {showTrailer && movie.trailerUrl && resolvedTrailer && (
            <div className="mt-7 overflow-hidden rounded-2xl border border-white/10 bg-black">
              <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-2.5 text-xs text-slate-300">
                <span className="truncate">
                  Official Trailer — {movie.title} ({resolvedTrailer.providerName})
                </span>
                <div className="flex items-center gap-3 shrink-0">
                  {resolvedTrailer.externalOpenUrl && (
                    <a
                      href={resolvedTrailer.externalOpenUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#38BDF8] hover:underline"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Open</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowTrailer(false)}
                    className="text-slate-400 hover:text-white"
                  >
                    Close
                  </button>
                </div>
              </div>
              {resolvedTrailer.kind === 'embed' ? (
                <iframe
                  src={resolvedTrailer.playbackUrl}
                  title={`${movie.title} Trailer`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                  allowFullScreen
                  referrerPolicy="no-referrer-when-downgrade"
                  className="aspect-video w-full border-0 bg-black"
                />
              ) : resolvedTrailer.kind === 'hls' ? (
                <video
                  ref={trailerVideoRef}
                  controls
                  autoPlay
                  playsInline
                  className="aspect-video w-full bg-black"
                />
              ) : (
                <video
                  src={resolvedTrailer.playbackUrl}
                  controls
                  autoPlay
                  playsInline
                  className="aspect-video w-full bg-black"
                />
              )}
            </div>
          )}
        </div>
      </div>

      {/* Related Movies */}
      {related.length > 0 && (
        <section className="mt-16 border-t border-white/8 pt-10">
          <h2 className="font-display text-xl font-bold text-white">Related Movies</h2>
          <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {related.map((peer) => (
              <MovieCard
                key={peer.id}
                movie={peer}
                inWatchlist={watchlistIds.has(peer.id)}
                onSelect={onSelectMovie}
                onQuickPlay={(m) => onPlayMovie(m, 0)}
                onToggleWatchlist={handleToggleWatchlist}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
