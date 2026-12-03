import React, { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Captions,
  ExternalLink,
  Maximize,
  Minimize,
  MonitorPlay,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  incrementMovieViewInFirestore,
  upsertWatchHistoryInFirestore,
} from '../lib/cinevaFirebase';
import { resolveMediaSource } from '../lib/mediaSource';
import { formatTimecode, type Movie } from '../types';

interface VideoPlayerModalProps {
  movie: Movie;
  initialProgressSeconds?: number;
  onClose: () => void;
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export function VideoPlayerModal({
  movie,
  initialProgressSeconds = 0,
  onClose,
}: VideoPlayerModalProps) {
  const { user, refreshLibrary } = useAuth();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const lastSyncRef = useRef<number>(0);
  const userUidRef = useRef<string | null>(user?.uid || null);
  userUidRef.current = user?.uid || null;

  const resolvedSource = useMemo(
    () => resolveMediaSource(movie.streamUrl),
    [movie.streamUrl]
  );

  const [forceEmbedFallback, setForceEmbedFallback] = useState(false);
  const [disableCorsAttr, setDisableCorsAttr] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [subtitlesOn, setSubtitlesOn] = useState(Boolean(movie.subtitleUrl));
  const [fullscreen, setFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [resumePrompt, setResumePrompt] = useState(
    () => initialProgressSeconds > 15 && resolvedSource.kind !== 'embed'
  );
  const [streamError, setStreamError] = useState<string | null>(null);

  const activeMode = forceEmbedFallback ? 'embed' : resolvedSource.kind;
  const shouldUseCors = Boolean(movie.subtitleUrl) && !disableCorsAttr;

  useEffect(() => {
    setForceEmbedFallback(false);
    setDisableCorsAttr(false);
    setStreamError(null);
    setCurrentTime(0);
    setDuration(0);
    setBufferedEnd(0);
    setResumePrompt(initialProgressSeconds > 15 && resolvedSource.kind !== 'embed');
  }, [movie.id, movie.streamUrl, initialProgressSeconds, resolvedSource.kind]);

  useEffect(() => {
    incrementMovieViewInFirestore(movie.id).catch(() => {});
  }, [movie.id]);

  // Record a lightweight view entry for external embeds whose iframe time cannot be read
  useEffect(() => {
    if (activeMode !== 'embed') return;
    const uid = userUidRef.current;
    if (!uid) return;
    const estDuration = Math.max(60, (movie.durationMinutes || 90) * 60);
    upsertWatchHistoryInFirestore(uid, movie.id, 15, estDuration).catch(() => {});
  }, [activeMode, movie.id, movie.durationMinutes]);

  const syncHistory = async (pos: number, dur: number, force = false) => {
    const uid = userUidRef.current;
    if (!uid || dur <= 0) return;
    const now = Date.now();
    if (!force && now - lastSyncRef.current < 5000) return;
    lastSyncRef.current = now;
    try {
      await upsertWatchHistoryInFirestore(
        uid,
        movie.id,
        Math.floor(pos),
        Math.floor(dur)
      );
    } catch {
      // silent progress sync failure
    }
  };

  useEffect(() => {
    const onFsChange = () => {
      setFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (videoRef.current) {
        syncHistory(videoRef.current.currentTime, videoRef.current.duration || 0, true);
        if (userUidRef.current) refreshLibrary().catch(() => {});
      }
    };
  }, []);

  // Attach HLS.js or direct video source cleanly
  useEffect(() => {
    const video = videoRef.current;
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (!video || activeMode === 'embed' || activeMode === 'invalid') {
      if (activeMode === 'invalid') {
        setStreamError(resolvedSource.label || 'Media URL is invalid.');
      }
      return;
    }

    if (activeMode === 'hls') {
      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
        });
        hlsRef.current = hls;
        hls.loadSource(resolvedSource.playbackUrl);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (!resumePrompt) {
            video.play().catch(() => {});
          }
        });
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            setStreamError(
              'HLS stream could not be loaded (CORS or network restriction). You can open the stream link directly.'
            );
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
          } else {
            hls.destroy();
            setStreamError('Unable to decode this HLS stream in the current browser.');
          }
        });
        return () => {
          hls.destroy();
          if (hlsRef.current === hls) hlsRef.current = null;
        };
      }

      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = resolvedSource.playbackUrl;
      } else {
        setStreamError('HLS playback is not supported in this browser.');
      }
      return;
    }

    // Direct HTML5 video playback
    video.src = resolvedSource.playbackUrl;
    video.load();
  }, [
    activeMode,
    resolvedSource.playbackUrl,
    resolvedSource.label,
    disableCorsAttr,
    resumePrompt,
  ]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !video.textTracks || video.textTracks.length === 0) return;
    for (let i = 0; i < video.textTracks.length; i += 1) {
      video.textTracks[i].mode = subtitlesOn ? 'showing' : 'hidden';
    }
  }, [subtitlesOn, duration]);

  const resetHideTimer = () => {
    setShowControls(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (playing && activeMode !== 'embed') {
      hideTimerRef.current = window.setTimeout(() => {
        setShowControls(false);
      }, 2800);
    }
  };

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video || activeMode === 'embed') return;
    if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  };

  const seekBy = (delta: number) => {
    const video = videoRef.current;
    if (!video || activeMode === 'embed') return;
    video.currentTime = Math.max(
      0,
      Math.min(video.duration || 0, video.currentTime + delta)
    );
    resetHideTimer();
  };

  const handleSeekBar = (e: React.ChangeEvent<HTMLInputElement>) => {
    const video = videoRef.current;
    if (!video || activeMode === 'embed') return;
    const target = Number(e.target.value);
    video.currentTime = target;
    setCurrentTime(target);
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = Number(e.target.value);
    setVolume(next);
    setMuted(next === 0);
    if (videoRef.current) {
      videoRef.current.volume = next;
      videoRef.current.muted = next === 0;
    }
  };

  const toggleMute = () => {
    if (!videoRef.current) return;
    const next = !muted;
    videoRef.current.muted = next;
    setMuted(next);
  };

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setPlaybackRate(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
  };

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      await containerRef.current.requestFullscreen().catch(() => {});
    } else {
      await document.exitFullscreen().catch(() => {});
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && !document.fullscreenElement) {
      handleClose();
      return;
    }
    if (activeMode === 'embed') {
      if (e.key === 'f' || e.key === 'F') toggleFullscreen();
      return;
    }
    if (e.key === ' ') {
      e.preventDefault();
      togglePlay();
    } else if (e.key === 'f' || e.key === 'F') {
      toggleFullscreen();
    } else if (e.key === 'm' || e.key === 'M') {
      toggleMute();
    } else if (e.key === 'ArrowRight') {
      seekBy(10);
    } else if (e.key === 'ArrowLeft') {
      seekBy(-10);
    }
  };

  const handleClose = async () => {
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (videoRef.current && activeMode !== 'embed') {
      await syncHistory(
        videoRef.current.currentTime,
        videoRef.current.duration || 0,
        true
      );
    }
    if (user) {
      refreshLibrary().catch(() => {});
    }
    onClose();
  };

  const handleResumeChoice = (resume: boolean) => {
    setResumePrompt(false);
    const video = videoRef.current;
    if (!video) return;
    if (resume && initialProgressSeconds > 0) {
      video.currentTime = initialProgressSeconds;
    } else {
      video.currentTime = 0;
    }
    video.play().catch(() => {});
  };

  const handleVideoError = () => {
    // Retry once without crossOrigin if an external host rejects CORS headers
    if (shouldUseCors) {
      setDisableCorsAttr(true);
      setStreamError(null);
      return;
    }
    // If an uncertain extensionless URL failed direct decoding, seamlessly try iframe embed
    if (resolvedSource.isUncertainExtensionless && !forceEmbedFallback) {
      setStreamError(null);
      setForceEmbedFallback(true);
      return;
    }
    setStreamError(
      'This video stream could not be decoded directly in your browser. Try Embed View or open the source link externally.'
    );
  };

  const progressPct = duration > 0 ? (currentTime / duration) * 100 : 0;
  const bufferedPct = duration > 0 ? (bufferedEnd / duration) * 100 : 0;

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onMouseMove={resetHideTimer}
      onClick={resetHideTimer}
      className="fixed inset-0 z-50 flex flex-col bg-black text-white focus:outline-none"
    >
      {/* Top Overlay Header */}
      <div
        className={`${
          activeMode === 'embed'
            ? 'relative border-b border-white/10 bg-[#08090D]'
            : 'absolute top-0 left-0 right-0 bg-gradient-to-b from-black/90 via-black/50 to-transparent'
        } z-20 flex items-center justify-between gap-4 px-4 py-3.5 sm:px-6 transition-opacity duration-200 ${
          showControls || activeMode === 'embed'
            ? 'opacity-100'
            : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="min-w-0">
          <h2 className="font-display text-lg font-semibold truncate text-white">
            {movie.title}
          </h2>
          <p className="text-xs text-slate-300 tabular-nums truncate">
            {movie.releaseYear} · {movie.quality} · {resolvedSource.providerName}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {resolvedSource.externalOpenUrl && (
            <a
              href={resolvedSource.externalOpenUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-black/60 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/15 hover:text-white whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[#38BDF8]" />
              <span className="hidden sm:inline">Open Source</span>
            </a>
          )}

          {activeMode === 'embed' && (
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-black/60 text-white transition-colors hover:bg-white/15"
            >
              {fullscreen ? (
                <Minimize className="h-4 w-4" />
              ) : (
                <Maximize className="h-4 w-4" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close video player"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-black/60 text-white transition-colors hover:bg-white/15"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Video / Embed Surface */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-black">
        {activeMode === 'embed' ? (
          <iframe
            key={resolvedSource.playbackUrl}
            src={resolvedSource.playbackUrl}
            title={movie.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
            allowFullScreen
            referrerPolicy="no-referrer-when-downgrade"
            className="h-full w-full border-0 bg-black"
          />
        ) : (
          <video
            ref={videoRef}
            poster={movie.posterUrl || undefined}
            playsInline
            crossOrigin={shouldUseCors ? 'anonymous' : undefined}
            onClick={togglePlay}
            onPlay={() => {
              setPlaying(true);
              resetHideTimer();
            }}
            onPause={() => {
              setPlaying(false);
              setShowControls(true);
              if (videoRef.current) {
                syncHistory(
                  videoRef.current.currentTime,
                  videoRef.current.duration || 0,
                  true
                );
              }
            }}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setDuration(v.duration || 0);
              if (!resumePrompt && activeMode === 'direct') {
                v.play().catch(() => {});
              }
            }}
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              setCurrentTime(v.currentTime);
              if (v.buffered.length > 0) {
                setBufferedEnd(v.buffered.end(v.buffered.length - 1));
              }
              syncHistory(v.currentTime, v.duration || 0);
            }}
            onEnded={(e) => {
              const v = e.currentTarget;
              syncHistory(v.duration || 0, v.duration || 0, true);
            }}
            onError={handleVideoError}
            className="h-full w-full object-contain"
          >
            {movie.subtitleUrl && !disableCorsAttr && (
              <track
                kind="subtitles"
                src={movie.subtitleUrl}
                srcLang="en"
                label={movie.subtitleLabel || 'English'}
                default={subtitlesOn}
              />
            )}
          </video>
        )}

        {resumePrompt && activeMode !== 'embed' && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#11131A] p-6 text-center shadow-2xl">
              <p className="text-xs font-medium text-[#38BDF8]">Resume Playback</p>
              <h3 className="mt-1 font-display text-xl font-bold text-white">
                Continue from {formatTimecode(initialProgressSeconds)}?
              </h3>
              <p className="mt-1.5 text-sm text-slate-400">
                Pick up right where you left off in {movie.title}.
              </p>
              <div className="mt-5 flex gap-3">
                <button
                  type="button"
                  onClick={() => handleResumeChoice(true)}
                  className="min-h-[44px] flex-1 rounded-xl bg-[#7C3AED] px-4 py-2 text-sm font-semibold text-white hover:bg-[#6D28D9]"
                >
                  Resume
                </button>
                <button
                  type="button"
                  onClick={() => handleResumeChoice(false)}
                  className="min-h-[44px] flex-1 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-white/10"
                >
                  Start Over
                </button>
              </div>
            </div>
          </div>
        )}

        {streamError && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/85 p-6">
            <div className="max-w-md rounded-2xl border border-red-500/30 bg-[#11131A] p-6 text-center">
              <p className="font-display text-lg font-semibold text-white">
                Playback Unavailable
              </p>
              <p className="mt-2 text-sm text-slate-300">{streamError}</p>
              <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                {!forceEmbedFallback && resolvedSource.playbackUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setStreamError(null);
                      setForceEmbedFallback(true);
                    }}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#38BDF8]/40 bg-[#38BDF8]/15 px-4 py-2 text-xs font-semibold text-[#38BDF8] hover:bg-[#38BDF8]/25"
                  >
                    <MonitorPlay className="h-4 w-4" />
                    <span>Try Embed View</span>
                  </button>
                )}
                {resolvedSource.externalOpenUrl && (
                  <a
                    href={resolvedSource.externalOpenUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>Open Source Link</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={handleClose}
                  className="min-h-[42px] rounded-xl bg-[#7C3AED] px-5 py-2 text-xs font-semibold text-white"
                >
                  Return to Details
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Controls Bar (Native / HLS HTML5 Video Only) */}
      {activeMode !== 'embed' && (
        <div
          className={`absolute bottom-0 left-0 right-0 z-20 bg-gradient-to-t from-black/95 via-black/70 to-transparent px-4 pb-5 pt-10 sm:px-6 transition-opacity duration-200 ${
            showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Scrubbable Progress Bar */}
          <div className="relative mb-3 flex items-center">
            <div className="relative h-1.5 w-full rounded-full bg-white/20">
              <div
                className="absolute left-0 top-0 h-full rounded-full bg-white/30"
                style={{ width: `${bufferedPct}%` }}
              />
              <div
                className="absolute left-0 top-0 h-full rounded-full bg-gradient-to-r from-[#7C3AED] to-[#38BDF8]"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <input
              type="range"
              aria-label="Seek video"
              min={0}
              max={duration || 100}
              step={0.5}
              value={currentTime}
              onChange={handleSeekBar}
              className="absolute inset-0 h-6 w-full cursor-pointer opacity-0"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? 'Pause' : 'Play'}
                className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#7C3AED] text-white hover:bg-[#6D28D9]"
              >
                {playing ? (
                  <Pause className="h-5 w-5 fill-current" />
                ) : (
                  <Play className="h-5 w-5 fill-current" />
                )}
              </button>

              <button
                type="button"
                onClick={() => seekBy(-10)}
                aria-label="Rewind 10 seconds"
                className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-200 hover:bg-white/10"
              >
                <RotateCcw className="h-5 w-5" />
              </button>

              <button
                type="button"
                onClick={() => seekBy(10)}
                aria-label="Forward 10 seconds"
                className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-200 hover:bg-white/10"
              >
                <RotateCw className="h-5 w-5" />
              </button>

              <div className="hidden sm:flex items-center gap-2 ml-1">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted ? 'Unmute' : 'Mute'}
                  className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-200 hover:bg-white/10"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="h-5 w-5" />
                  ) : (
                    <Volume2 className="h-5 w-5" />
                  )}
                </button>
                <input
                  type="range"
                  aria-label="Volume"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={handleVolumeChange}
                  className="h-1 w-20 accent-[#38BDF8]"
                />
              </div>

              <span className="ml-2 font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap">
                {formatTimecode(currentTime)} / {formatTimecode(duration)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={cycleSpeed}
                aria-label="Playback speed"
                className="min-h-[40px] rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 font-mono text-xs font-medium text-slate-200 hover:bg-white/10 tabular-nums whitespace-nowrap"
              >
                {playbackRate}x
              </button>

              {movie.subtitleUrl && !disableCorsAttr && (
                <button
                  type="button"
                  onClick={() => setSubtitlesOn((prev) => !prev)}
                  aria-label="Toggle subtitles"
                  className={`flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    subtitlesOn
                      ? 'border-[#38BDF8]/60 bg-[#38BDF8]/20 text-[#38BDF8]'
                      : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <Captions className="h-4 w-4" />
                  <span>CC</span>
                </button>
              )}

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-200 hover:bg-white/10"
              >
                {fullscreen ? (
                  <Minimize className="h-5 w-5" />
                ) : (
                  <Maximize className="h-5 w-5" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
