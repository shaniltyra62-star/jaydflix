import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  FolderPlus,
  HardDrive,
  Link2,
  Lock,
  LogOut,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  addAdminEmailToFirestore,
  createMovieInFirestore,
  deleteCategoryInFirestore,
  deleteMovieInFirestore,
  fetchAdminEmailsFromFirestore,
  fetchAdminMoviesAndStats,
  getDefaultCategories,
  isValidHttpsUrl,
  quickToggleMovieFieldInFirestore,
  removeAdminEmailFromFirestore,
  updateMovieInFirestore,
  upsertCategoryInFirestore,
} from '../lib/cinevaFirebase';
import {
  AUTHORIZED_ADMIN_EMAILS,
  FIREBASE_PROJECT_ID,
  formatReadableFirebaseError,
} from '../lib/firebase';
import { extractMediaUrlInput, resolveMediaSource } from '../lib/mediaSource';
import {
  checkFirebaseStorageStatus,
  formatEta,
  formatSpeed,
  getMaxVideoUploadBytes,
  ResumableFirebaseUploader,
  validateMediaFile,
  type MediaUploadProgress,
  type StorageDiagnosticStatus,
} from '../lib/firebaseStorageUploader';
import {
  JAYDFLIX_GENRES,
  formatBytes,
  formatDuration,
  type AdminEmailEntry,
  type AdminStats,
  type CategoryItem,
  type Movie,
} from '../types';

interface AdminDashboardViewProps {
  onExitAdmin: () => void;
  onCatalogChanged: () => void;
}

export function AdminDashboardView({
  onExitAdmin,
  onCatalogChanged,
}: AdminDashboardViewProps) {
  const {
    user,
    loading: authLoading,
    signInWithGoogle,
    signInWithEmail,
    resendVerificationEmail,
    refreshSession,
    logout,
  } = useAuth();

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [adminMovies, setAdminMovies] = useState<Movie[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>(() => getDefaultCategories());
  const [adminEmails, setAdminEmails] = useState<AdminEmailEntry[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [storageStatus, setStorageStatus] = useState<StorageDiagnosticStatus | null>(null);
  const [showStorageGuide, setShowStorageGuide] = useState(false);
  const [recheckingStorage, setRecheckingStorage] = useState(false);
  const [deploymentInfo, setDeploymentInfo] = useState<{
    projectId: string;
    runtime: string;
    region: string;
    maxVideoUploadBytes: number;
    configured: boolean;
    adminSdkReady: boolean;
  } | null>(null);

  // Auth form state
  const [authBusy, setAuthBusy] = useState(false);
  const [gateEmail, setGateEmail] = useState('');
  const [gatePassword, setGatePassword] = useState('');
  const [gateVerifyMsg, setGateVerifyMsg] = useState<string | null>(null);

  // Authorized admin emails state
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminNote, setNewAdminNote] = useState('');
  const [adminEmailBusy, setAdminEmailBusy] = useState(false);
  const [adminEmailSuccess, setAdminEmailSuccess] = useState<string | null>(null);
  const [adminEmailError, setAdminEmailError] = useState<string | null>(null);

  // Category editor state
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategorySort, setNewCategorySort] = useState('10');
  const [categoryBusy, setCategoryBusy] = useState(false);

  // Upload / Edit modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingMovie, setEditingMovie] = useState<Movie | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [releaseYear, setReleaseYear] = useState(String(new Date().getFullYear()));
  const [durationMinutes, setDurationMinutes] = useState('110');
  const [selectedGenres, setSelectedGenres] = useState<string[]>(['Drama']);
  const [quality, setQuality] = useState<'720p' | '1080p' | '4K'>('1080p');
  const [subtitleLabel, setSubtitleLabel] = useState('English');
  const [isPublished, setIsPublished] = useState(true);
  const [isFeatured, setIsFeatured] = useState(false);
  const [isDownloadable, setIsDownloadable] = useState(true);

  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [posterFile, setPosterFile] = useState<File | null>(null);
  const [trailerFile, setTrailerFile] = useState<File | null>(null);
  const [subtitleFile, setSubtitleFile] = useState<File | null>(null);

  const [videoUrl, setVideoUrl] = useState('');
  const [posterUrl, setPosterUrl] = useState('');
  const [trailerUrl, setTrailerUrl] = useState('');
  const [subtitleUrl, setSubtitleUrl] = useState('');

  const videoUploaderRef = useRef<ResumableFirebaseUploader | null>(null);
  const trailerUploaderRef = useRef<ResumableFirebaseUploader | null>(null);
  const posterUploaderRef = useRef<ResumableFirebaseUploader | null>(null);
  const subtitleUploaderRef = useRef<ResumableFirebaseUploader | null>(null);

  const [videoProgress, setVideoProgress] = useState<MediaUploadProgress | null>(null);
  const [trailerProgress, setTrailerProgress] = useState<MediaUploadProgress | null>(null);
  const [posterProgress, setPosterProgress] = useState<MediaUploadProgress | null>(null);
  const [subtitleProgress, setSubtitleProgress] = useState<MediaUploadProgress | null>(null);

  const [uploadedVideoAsset, setUploadedVideoAsset] = useState<{
    downloadUrl: string;
    storagePath: string;
    fileSizeBytes: number;
  } | null>(null);
  const [uploadedTrailerAsset, setUploadedTrailerAsset] = useState<{
    downloadUrl: string;
    storagePath: string;
  } | null>(null);
  const [uploadedPosterAsset, setUploadedPosterAsset] = useState<{
    downloadUrl: string;
    storagePath: string;
  } | null>(null);
  const [uploadedSubtitleAsset, setUploadedSubtitleAsset] = useState<{
    downloadUrl: string;
    storagePath: string;
  } | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  const maxVideoBytes = useMemo(
    () => deploymentInfo?.maxVideoUploadBytes || getMaxVideoUploadBytes(),
    [deploymentInfo?.maxVideoUploadBytes]
  );

  const availableGenres = useMemo(() => {
    const merged = new Set<string>(categories.map((c) => c.name));
    if (merged.size === 0) {
      JAYDFLIX_GENRES.forEach((g) => merged.add(g));
    }
    return Array.from(merged);
  }, [categories]);

  const detectedVideoSource = useMemo(
    () => (videoUrl.trim() ? resolveMediaSource(videoUrl) : null),
    [videoUrl]
  );

  const detectedTrailerSource = useMemo(
    () => (trailerUrl.trim() ? resolveMediaSource(trailerUrl) : null),
    [trailerUrl]
  );

  const handleRecheckStorage = async () => {
    setRecheckingStorage(true);
    try {
      const next = await checkFirebaseStorageStatus();
      setStorageStatus(next);
    } finally {
      setRecheckingStorage(false);
    }
  };

  const loadAdminData = useCallback(async () => {
    if (user?.role !== 'admin') return;
    setLoadingData(true);
    setError(null);
    try {
      const [data, bucketStatus, allowList, healthRes, configRes] = await Promise.all([
        fetchAdminMoviesAndStats(),
        checkFirebaseStorageStatus(),
        fetchAdminEmailsFromFirestore().catch(() => [] as AdminEmailEntry[]),
        fetch('/api/health')
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch('/api/config')
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);
      setStats(data.stats);
      setAdminMovies(data.movies);
      setCategories(data.categories);
      setAdminEmails(data.adminEmails ?? allowList);
      setStorageStatus(bucketStatus);
      setDeploymentInfo({
        projectId: configRes?.projectId || healthRes?.projectId || FIREBASE_PROJECT_ID,
        runtime: healthRes?.runtime || 'firebase-client',
        region: healthRes?.region || 'europe-west2',
        maxVideoUploadBytes:
          Number(configRes?.maxVideoUploadBytes) || getMaxVideoUploadBytes(),
        configured: Boolean(configRes?.configured ?? healthRes?.configured ?? true),
        adminSdkReady: Boolean(configRes?.adminSdkReady ?? healthRes?.adminSdkReady),
      });
    } catch (err: any) {
      setError(formatReadableFirebaseError(err));
    } finally {
      setLoadingData(false);
    }
  }, [user?.role]);

  useEffect(() => {
    if (user?.role === 'admin') {
      loadAdminData();
    }
  }, [user?.role, loadAdminData]);

  const handleAdminGoogleLogin = async () => {
    setAuthBusy(true);
    setError(null);
    try {
      await signInWithGoogle();
    } catch (err: any) {
      setError(err?.message || 'Google authentication failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAdminEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setError(null);
    try {
      await signInWithEmail(gateEmail, gatePassword);
    } catch (err: any) {
      setError(err?.message || 'Email sign-in failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGateResend = async () => {
    setAuthBusy(true);
    setGateVerifyMsg(null);
    try {
      await resendVerificationEmail();
      setGateVerifyMsg('Verification email sent. Check your inbox and spam folder.');
    } catch (err: any) {
      setGateVerifyMsg(err?.message || 'Could not send verification email.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGateRefresh = async () => {
    setAuthBusy(true);
    setGateVerifyMsg(null);
    try {
      await refreshSession();
      setGateVerifyMsg('Checked latest verification & admin status.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAddAdminEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAdminEmail.trim()) return;
    setAdminEmailBusy(true);
    setAdminEmailError(null);
    setAdminEmailSuccess(null);
    try {
      const created = await addAdminEmailToFirestore(newAdminEmail, newAdminNote);
      setNewAdminEmail('');
      setNewAdminNote('');
      setAdminEmailSuccess(
        `Added ${created.email}. Once signed in with a verified email, they can upload and link movies in Studio.`
      );
      const updated = await fetchAdminEmailsFromFirestore().catch(() => []);
      setAdminEmails(updated);
    } catch (err: any) {
      setAdminEmailError(err?.message || 'Failed to add administrator email.');
    } finally {
      setAdminEmailBusy(false);
    }
  };

  const handleRemoveAdminEmail = async (emailToRemove: string) => {
    setAdminEmailBusy(true);
    setAdminEmailError(null);
    setAdminEmailSuccess(null);
    try {
      await removeAdminEmailFromFirestore(emailToRemove);
      setAdminEmailSuccess(`Removed ${emailToRemove} from authorized uploaders.`);
      const updated = await fetchAdminEmailsFromFirestore().catch(() => []);
      setAdminEmails(updated);
    } catch (err: any) {
      setAdminEmailError(err?.message || 'Failed to remove administrator email.');
    } finally {
      setAdminEmailBusy(false);
    }
  };

  const resetUploadRunners = () => {
    videoUploaderRef.current?.cancel();
    trailerUploaderRef.current?.cancel();
    posterUploaderRef.current?.cancel();
    subtitleUploaderRef.current?.cancel();
    videoUploaderRef.current = null;
    trailerUploaderRef.current = null;
    posterUploaderRef.current = null;
    subtitleUploaderRef.current = null;
    setVideoProgress(null);
    setTrailerProgress(null);
    setPosterProgress(null);
    setSubtitleProgress(null);
    setUploadedVideoAsset(null);
    setUploadedTrailerAsset(null);
    setUploadedPosterAsset(null);
    setUploadedSubtitleAsset(null);
  };

  const openCreateModal = () => {
    resetUploadRunners();
    setEditingMovie(null);
    setTitle('');
    setDescription('');
    setReleaseYear(String(new Date().getFullYear()));
    setDurationMinutes('110');
    setSelectedGenres(['Drama']);
    setQuality('1080p');
    setSubtitleLabel('English');
    setIsPublished(true);
    setIsFeatured(false);
    setIsDownloadable(true);
    setVideoFile(null);
    setPosterFile(null);
    setTrailerFile(null);
    setSubtitleFile(null);
    setVideoUrl('');
    setPosterUrl('');
    setTrailerUrl('');
    setSubtitleUrl('');
    setFormError(null);
    setEditorOpen(true);
  };

  const openEditModal = (movie: Movie) => {
    resetUploadRunners();
    setEditingMovie(movie);
    setTitle(movie.title);
    setDescription(movie.description);
    setReleaseYear(String(movie.releaseYear));
    setDurationMinutes(String(movie.durationMinutes));
    setSelectedGenres(movie.genres.length ? movie.genres : ['Drama']);
    setQuality((movie.quality as '720p' | '1080p' | '4K') || '1080p');
    setSubtitleLabel(movie.subtitleLabel || 'English');
    setIsPublished(movie.isPublished);
    setIsFeatured(movie.isFeatured);
    setIsDownloadable(movie.isDownloadable);
    setVideoFile(null);
    setPosterFile(null);
    setTrailerFile(null);
    setSubtitleFile(null);
    setVideoUrl(movie.streamUrl || '');
    setPosterUrl(movie.posterUrl || '');
    setTrailerUrl(movie.trailerUrl || '');
    setSubtitleUrl(movie.subtitleUrl || '');
    setFormError(null);
    setEditorOpen(true);
  };

  const handleCloseEditor = () => {
    resetUploadRunners();
    setEditorOpen(false);
    setSubmitting(false);
  };

  const toggleGenre = (genre: string) => {
    setSelectedGenres((prev) =>
      prev.includes(genre) ? prev.filter((g) => g !== genre) : [...prev, genre]
    );
  };

  const handleFileChange = (
    kind: 'video' | 'trailer' | 'poster' | 'subtitle',
    file: File | null
  ) => {
    if (kind === 'video') {
      videoUploaderRef.current?.cancel();
      videoUploaderRef.current = null;
      setUploadedVideoAsset(null);
      setVideoProgress(null);
      if (!file) {
        setVideoFile(null);
        return;
      }
      const check = validateMediaFile(file, 'video');
      if (!check.valid) {
        setFormError(`Feature Video: ${check.error}`);
        setVideoFile(null);
        return;
      }
      setFormError(null);
      setVideoFile(file);
    } else if (kind === 'trailer') {
      trailerUploaderRef.current?.cancel();
      trailerUploaderRef.current = null;
      setUploadedTrailerAsset(null);
      setTrailerProgress(null);
      if (!file) {
        setTrailerFile(null);
        return;
      }
      const check = validateMediaFile(file, 'trailer');
      if (!check.valid) {
        setFormError(`Trailer Video: ${check.error}`);
        setTrailerFile(null);
        return;
      }
      setFormError(null);
      setTrailerFile(file);
    } else if (kind === 'poster') {
      posterUploaderRef.current?.cancel();
      posterUploaderRef.current = null;
      setUploadedPosterAsset(null);
      setPosterProgress(null);
      if (!file) {
        setPosterFile(null);
        return;
      }
      const check = validateMediaFile(file, 'poster');
      if (!check.valid) {
        setFormError(`Poster Image: ${check.error}`);
        setPosterFile(null);
        return;
      }
      setFormError(null);
      setPosterFile(file);
    } else {
      subtitleUploaderRef.current?.cancel();
      subtitleUploaderRef.current = null;
      setUploadedSubtitleAsset(null);
      setSubtitleProgress(null);
      if (!file) {
        setSubtitleFile(null);
        return;
      }
      const check = validateMediaFile(file, 'subtitle');
      if (!check.valid) {
        setFormError(`Subtitle Track: ${check.error}`);
        setSubtitleFile(null);
        return;
      }
      setFormError(null);
      setSubtitleFile(file);
    }
  };

  const runMovieUploadAndCommit = async () => {
    if (!title.trim()) {
      setFormError('Movie title is required.');
      return;
    }
    if (description.trim().length < 10) {
      setFormError('Description / Synopsis must be at least 10 characters.');
      return;
    }
    if (selectedGenres.length === 0) {
      setFormError('Select at least one genre.');
      return;
    }

    const trimmedVideoUrl = extractMediaUrlInput(videoUrl);
    const trimmedPosterUrl = posterUrl.trim();
    const trimmedTrailerUrl = extractMediaUrlInput(trailerUrl);
    const trimmedSubtitleUrl = subtitleUrl.trim();

    if (!videoFile && !uploadedVideoAsset) {
      if (!trimmedVideoUrl || !isValidHttpsUrl(trimmedVideoUrl)) {
        setFormError(
          'Select a video file to upload via Firebase Storage or provide an authorized https:// video URL.'
        );
        return;
      }
    }
    if (!posterFile && !uploadedPosterAsset && trimmedPosterUrl && !isValidHttpsUrl(trimmedPosterUrl)) {
      setFormError('Poster URL must be a valid https:// URL.');
      return;
    }
    if (!trailerFile && !uploadedTrailerAsset && trimmedTrailerUrl && !isValidHttpsUrl(trimmedTrailerUrl)) {
      setFormError('Trailer URL must be a valid https:// URL.');
      return;
    }
    if (!subtitleFile && !uploadedSubtitleAsset && trimmedSubtitleUrl && !isValidHttpsUrl(trimmedSubtitleUrl)) {
      setFormError('Subtitle URL must be a valid https:// URL.');
      return;
    }

    setSubmitting(true);
    setFormError(null);

    try {
      // Step 1: Feature Video upload via Firebase Storage
      let finalVideoAsset = uploadedVideoAsset;
      if (videoFile && !finalVideoAsset) {
        if (!videoUploaderRef.current) {
          videoUploaderRef.current = new ResumableFirebaseUploader(
            videoFile,
            'video',
            setVideoProgress
          );
        }
        const res = await videoUploaderRef.current.startOrResume();
        finalVideoAsset = {
          downloadUrl: res.downloadUrl,
          storagePath: res.storagePath,
          fileSizeBytes: videoFile.size,
        };
        setUploadedVideoAsset(finalVideoAsset);
      }

      // Step 2: Trailer Video upload if selected
      let finalTrailerAsset = uploadedTrailerAsset;
      if (trailerFile && !finalTrailerAsset) {
        if (!trailerUploaderRef.current) {
          trailerUploaderRef.current = new ResumableFirebaseUploader(
            trailerFile,
            'trailer',
            setTrailerProgress
          );
        }
        const res = await trailerUploaderRef.current.startOrResume();
        finalTrailerAsset = res;
        setUploadedTrailerAsset(finalTrailerAsset);
      }

      // Step 3: Poster Image upload if selected
      let finalPosterAsset = uploadedPosterAsset;
      if (posterFile && !finalPosterAsset) {
        if (!posterUploaderRef.current) {
          posterUploaderRef.current = new ResumableFirebaseUploader(
            posterFile,
            'poster',
            setPosterProgress
          );
        }
        const res = await posterUploaderRef.current.startOrResume();
        finalPosterAsset = res;
        setUploadedPosterAsset(finalPosterAsset);
      }

      // Step 4: Subtitle (.vtt) upload if selected
      let finalSubtitleAsset = uploadedSubtitleAsset;
      if (subtitleFile && !finalSubtitleAsset) {
        if (!subtitleUploaderRef.current) {
          subtitleUploaderRef.current = new ResumableFirebaseUploader(
            subtitleFile,
            'subtitle',
            setSubtitleProgress
          );
        }
        const res = await subtitleUploaderRef.current.startOrResume();
        finalSubtitleAsset = res;
        setUploadedSubtitleAsset(finalSubtitleAsset);
      }

      // Step 5: Save metadata to Cloud Firestore ONLY AFTER Storage uploads succeed
      const streamUrlFinal = finalVideoAsset
        ? finalVideoAsset.downloadUrl
        : trimmedVideoUrl || editingMovie?.streamUrl || '';
      const videoStoragePathFinal = finalVideoAsset
        ? finalVideoAsset.storagePath
        : editingMovie && streamUrlFinal === editingMovie.streamUrl
        ? editingMovie.videoStoragePath || null
        : null;
      const fileSizeFinal = finalVideoAsset
        ? finalVideoAsset.fileSizeBytes
        : editingMovie && streamUrlFinal === editingMovie.streamUrl
        ? editingMovie.fileSizeBytes
        : 0;

      const posterUrlFinal = finalPosterAsset
        ? finalPosterAsset.downloadUrl
        : trimmedPosterUrl || null;
      const posterStoragePathFinal = finalPosterAsset
        ? finalPosterAsset.storagePath
        : editingMovie && posterUrlFinal === editingMovie.posterUrl
        ? editingMovie.posterStoragePath || null
        : null;

      const trailerUrlFinal = finalTrailerAsset
        ? finalTrailerAsset.downloadUrl
        : trimmedTrailerUrl || null;
      const trailerStoragePathFinal = finalTrailerAsset
        ? finalTrailerAsset.storagePath
        : editingMovie && trailerUrlFinal === editingMovie.trailerUrl
        ? editingMovie.trailerStoragePath || null
        : null;

      const subtitleUrlFinal = finalSubtitleAsset
        ? finalSubtitleAsset.downloadUrl
        : trimmedSubtitleUrl || null;
      const subtitleStoragePathFinal = finalSubtitleAsset
        ? finalSubtitleAsset.storagePath
        : editingMovie && subtitleUrlFinal === editingMovie.subtitleUrl
        ? editingMovie.subtitleStoragePath || null
        : null;

      const payload = {
        title,
        description,
        releaseYear: Number(releaseYear),
        durationMinutes: Number(durationMinutes),
        genres: selectedGenres,
        quality,
        fileSizeBytes: fileSizeFinal,
        streamUrl: streamUrlFinal,
        posterUrl: posterUrlFinal,
        trailerUrl: trailerUrlFinal,
        subtitleUrl: subtitleUrlFinal,
        subtitleLabel,
        videoStoragePath: videoStoragePathFinal,
        posterStoragePath: posterStoragePathFinal,
        trailerStoragePath: trailerStoragePathFinal,
        subtitleStoragePath: subtitleStoragePathFinal,
        isPublished,
        isFeatured,
        isDownloadable,
      };

      if (editingMovie) {
        await updateMovieInFirestore(editingMovie, payload);
      } else {
        await createMovieInFirestore(payload);
      }

      videoUploaderRef.current = null;
      trailerUploaderRef.current = null;
      posterUploaderRef.current = null;
      subtitleUploaderRef.current = null;
      setEditorOpen(false);
      await loadAdminData();
      onCatalogChanged();
    } catch (err: any) {
      if (err?.message !== 'UPLOAD_CANCELLED_BY_USER') {
        setFormError(err?.message || 'Upload failed. Click Retry or use an authorized HTTPS URL.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const submitMovieForm = async (e: React.FormEvent) => {
    e.preventDefault();
    await runMovieUploadAndCommit();
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    setCategoryBusy(true);
    setError(null);
    try {
      await upsertCategoryInFirestore(newCategoryName, Number(newCategorySort) || 0);
      setNewCategoryName('');
      await loadAdminData();
      onCatalogChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to save category.');
    } finally {
      setCategoryBusy(false);
    }
  };

  const handleDeleteCategory = async (cat: CategoryItem) => {
    setCategoryBusy(true);
    setError(null);
    try {
      await deleteCategoryInFirestore(cat.id);
      await loadAdminData();
      onCatalogChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete category.');
    } finally {
      setCategoryBusy(false);
    }
  };

  const quickToggle = async (
    movie: Movie,
    field: 'isPublished' | 'isFeatured' | 'isDownloadable'
  ) => {
    try {
      await quickToggleMovieFieldInFirestore(movie.id, field, !movie[field]);
      await loadAdminData();
      onCatalogChanged();
    } catch (err: any) {
      setError(err?.message || 'Update failed.');
    }
  };

  const handleDelete = async (movie: Movie) => {
    try {
      await deleteMovieInFirestore(movie);
      await loadAdminData();
      onCatalogChanged();
    } catch (err: any) {
      setError(err?.message || 'Delete failed.');
    }
  };

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#08090D] text-slate-400">
        Verifying access...
      </div>
    );
  }

  // RESTRICTED GATE FOR NON-ADMINS
  if (!user || user.role !== 'admin') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#08090D] px-4 py-12">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#11131A] p-7 shadow-2xl">
          <div className="flex items-center gap-2.5 text-[#38BDF8]">
            <Lock className="h-5 w-5" />
            <span className="text-xs font-semibold">JaydFlix Studio Portal</span>
          </div>

          {user ? (
            <>
              <h1 className="mt-3 font-display text-2xl font-bold text-white">
                {user.emailVerified ? 'Restricted Access' : 'Email Verification Required'}
              </h1>
              <p className="mt-2 text-sm text-slate-400">
                {user.emailVerified
                  ? `Signed in as ${user.email}, which is not currently on the JaydFlix authorized admins list.`
                  : `Signed in as ${user.email}. If your email is on the authorized admins list, verify your email first to unlock Studio movie uploads.`}
              </p>

              {!user.emailVerified && (
                <div className="mt-4 space-y-2.5 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3.5 text-xs text-amber-100">
                  {gateVerifyMsg && <p>{gateVerifyMsg}</p>}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={handleGateResend}
                      className="min-h-[36px] rounded-lg border border-amber-400/40 bg-amber-400/15 px-3 py-1.5 font-semibold text-amber-100 hover:bg-amber-400/25 disabled:opacity-50"
                    >
                      Resend Verification
                    </button>
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={handleGateRefresh}
                      className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#08090D] px-3 py-1.5 font-medium text-white disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${authBusy ? 'animate-spin' : ''}`} />
                      <span>I&apos;ve Verified</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="mt-6 flex gap-3">
                <button
                  type="button"
                  onClick={onExitAdmin}
                  className="min-h-[44px] flex-1 rounded-xl bg-[#7C3AED] px-4 py-2 text-sm font-semibold text-white"
                >
                  Return to JaydFlix
                </button>
                <button
                  type="button"
                  onClick={logout}
                  className="min-h-[44px] rounded-xl border border-white/12 px-4 py-2 text-sm text-slate-300"
                >
                  Sign Out
                </button>
              </div>
            </>
          ) : (
            <>
              <h1 className="mt-3 font-display text-2xl font-bold text-white">
                Administrator Sign In
              </h1>
              <p className="mt-1.5 text-sm text-slate-400">
                Sign in with an authorized administrator email to upload or link movies.
              </p>
              {error && (
                <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
                  {error}
                </div>
              )}

              <form onSubmit={handleAdminEmailLogin} className="mt-4 space-y-3">
                <input
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="Admin email address"
                  value={gateEmail}
                  onChange={(e) => setGateEmail(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#08090D] px-3.5 text-sm text-white placeholder-slate-500 focus:border-[#38BDF8] focus:outline-none"
                />
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  placeholder="Password"
                  value={gatePassword}
                  onChange={(e) => setGatePassword(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#08090D] px-3.5 text-sm text-white placeholder-slate-500 focus:border-[#38BDF8] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={authBusy}
                  className="min-h-[44px] w-full rounded-xl bg-[#7C3AED] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-50"
                >
                  {authBusy ? 'Verifying...' : 'Sign In with Email'}
                </button>
              </form>

              <div className="my-3.5 flex items-center gap-3">
                <div className="h-px flex-1 bg-white/10" />
                <span className="text-[11px] text-slate-500">or</span>
                <div className="h-px flex-1 bg-white/10" />
              </div>

              <button
                type="button"
                disabled={authBusy}
                onClick={handleAdminGoogleLogin}
                className="min-h-[44px] w-full rounded-xl border border-white/12 bg-[#181B26] px-4 py-2.5 text-sm font-semibold text-white hover:border-[#38BDF8]/50 disabled:opacity-50"
              >
                {authBusy ? 'Verifying...' : 'Continue with Google'}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onExitAdmin}
            className="mt-5 w-full text-center text-xs text-slate-400 hover:text-white"
          >
            Back to JaydFlix Home
          </button>
        </div>
      </div>
    );
  }

  const visibleAdminMovies = adminMovies.filter((m) =>
    m.title.toLowerCase().includes(searchTerm.trim().toLowerCase())
  );

  return (
    <div className="min-h-screen bg-[#08090D] text-slate-100">
      {/* Studio Top Bar */}
      <header className="sticky top-0 z-30 border-b border-white/8 bg-[#08090D]/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-5 w-5 text-[#38BDF8]" />
            <span className="font-display text-lg font-bold text-white whitespace-nowrap">
              JaydFlix Studio
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onExitAdmin}
              className="min-h-[38px] rounded-lg border border-white/12 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white whitespace-nowrap"
            >
              View Public Site
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#7C3AED] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#6D28D9] whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>Upload / Link Movie</span>
            </button>
            <button
              type="button"
              onClick={logout}
              aria-label="Sign out"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-slate-400 hover:text-white"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8">
        {error && (
          <div className="mb-6 rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-sm text-red-200">
            {error}
          </div>
        )}

        {/* Storage & Deployment Status (Admin-only) */}
        <div className="mb-6 grid gap-4 lg:grid-cols-2">
          {storageStatus && (
            <div
              className={`rounded-2xl border p-4 text-xs ${
                storageStatus.state === 'ready'
                  ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-100'
                  : 'border-amber-500/25 bg-amber-500/10 text-amber-100'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  {storageStatus.state === 'ready' ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  )}
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 font-semibold">
                      <HardDrive className="h-3.5 w-3.5" />
                      <span>Firebase Cloud Storage ({storageStatus.bucket})</span>
                    </div>
                    <p className="leading-relaxed opacity-90">{storageStatus.message}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={recheckingStorage}
                    onClick={handleRecheckStorage}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/15 bg-black/25 px-2.5 text-[11px] font-medium text-white hover:bg-black/40 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${recheckingStorage ? 'animate-spin' : ''}`} />
                    <span>Test</span>
                  </button>
                  {storageStatus.state !== 'ready' && (
                    <button
                      type="button"
                      onClick={() => setShowStorageGuide((prev) => !prev)}
                      className="h-8 rounded-lg border border-amber-400/35 bg-amber-400/15 px-2.5 text-[11px] font-semibold text-amber-100 hover:bg-amber-400/25"
                    >
                      {showStorageGuide ? 'Hide Setup' : 'Setup Guide'}
                    </button>
                  )}
                </div>
              </div>

              {showStorageGuide && storageStatus.state !== 'ready' && (
                <div className="mt-3 space-y-2 border-t border-amber-400/20 pt-3 text-[11px] leading-relaxed text-amber-50/90">
                  <p>
                    1. In Firebase Console → <strong>Storage</strong>, click <strong>Get Started</strong> to activate the bucket. Note: newer Firebase projects may require upgrading to the <strong>Blaze</strong> pay-as-you-go billing plan before Cloud Storage buckets can be provisioned.
                  </p>
                  <p>
                    2. Deploy <code className="rounded bg-black/35 px-1 py-0.5 font-mono">storage.rules</code> so verified admins can write under{' '}
                    <code className="rounded bg-black/35 px-1 py-0.5 font-mono">/movies/&#123;allPaths=**&#125;</code>{' '}
                    when <code className="rounded bg-black/35 px-1 py-0.5 font-mono">request.auth.token.email_verified == true</code>.
                  </p>
                  <p>
                    3. External links (YouTube, Google Drive, Vimeo, HLS <code className="rounded bg-black/35 px-1 py-0.5 font-mono">.m3u8</code>, or direct MP4 URLs) work immediately at zero storage cost.
                  </p>
                </div>
              )}
            </div>
          )}

          {deploymentInfo && (
            <div className="flex items-start gap-3 rounded-2xl border border-[#38BDF8]/25 bg-[#11131A] p-4 text-xs text-slate-200">
              <Server className="mt-0.5 h-4 w-4 shrink-0 text-[#38BDF8]" />
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 font-semibold text-white">
                  <span>Firebase Backend Connected</span>
                  <span className="font-mono text-[11px] font-normal text-[#38BDF8]">
                    {deploymentInfo.projectId} · {deploymentInfo.runtime} · {deploymentInfo.region}
                  </span>
                </div>
                <p className="leading-relaxed text-slate-400">
                  {deploymentInfo.adminSdkReady
                    ? 'Firebase Admin SDK active for server-side verification, signed Storage URLs, and catalog mutations.'
                    : 'Token verification active. Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY in Vercel to enable full Admin SDK mutations.'}{' '}
                  Max upload:{' '}
                  <span className="font-mono text-slate-200 tabular-nums">
                    {formatBytes(deploymentInfo.maxVideoUploadBytes)}
                  </span>
                  .
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Analytics Strip */}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          <StatTile label="Total Movies" value={stats?.totalMovies ?? 0} />
          <StatTile label="Published Titles" value={stats?.publishedMovies ?? 0} />
          <StatTile
            label="Registered Users"
            value={stats?.totalUsers ?? '—'}
          />
          <StatTile label="Total Views" value={stats?.totalViews ?? 0} />
          <StatTile label="Total Downloads" value={stats?.totalDownloads ?? 0} />
        </div>

        {/* Category Management */}
        <section className="mt-8 rounded-2xl border border-white/8 bg-[#11131A] p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                Category Management
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Manage genres displayed across the JaydFlix catalog and category directory.
              </p>
            </div>

            <form onSubmit={handleAddCategory} className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                required
                minLength={2}
                maxLength={40}
                placeholder="New genre name..."
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                className="min-h-[38px] rounded-xl border border-white/10 bg-[#08090D] px-3 text-xs text-white placeholder-slate-500 focus:border-[#38BDF8] focus:outline-none"
              />
              <input
                type="number"
                min={0}
                max={1000}
                title="Sort order"
                value={newCategorySort}
                onChange={(e) => setNewCategorySort(e.target.value)}
                className="min-h-[38px] w-20 rounded-xl border border-white/10 bg-[#08090D] px-3 font-mono text-xs text-white focus:border-[#38BDF8] focus:outline-none"
              />
              <button
                type="submit"
                disabled={categoryBusy}
                className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#7C3AED] px-3.5 text-xs font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-50"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>Add Category</span>
              </button>
            </form>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-[#08090D] px-3 py-1.5 text-xs text-slate-200"
              >
                <span className="font-medium">{cat.name}</span>
                <span className="font-mono text-[10px] text-slate-500">#{cat.sortOrder}</span>
                <button
                  type="button"
                  disabled={categoryBusy}
                  onClick={() => handleDeleteCategory(cat)}
                  aria-label={`Delete category ${cat.name}`}
                  className="rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-red-300"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Authorized Admins (Movie Uploaders) */}
        <section className="mt-8 rounded-2xl border border-white/8 bg-[#11131A] p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                Authorized Movie Uploaders
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Any verified email on this list can sign in to Studio to upload files or link movie streams.
              </p>
            </div>

            <form onSubmit={handleAddAdminEmail} className="flex flex-wrap items-center gap-2">
              <input
                type="email"
                required
                placeholder="uploader@example.com"
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                className="min-h-[38px] rounded-xl border border-white/10 bg-[#08090D] px-3 text-xs text-white placeholder-slate-500 focus:border-[#38BDF8] focus:outline-none"
              />
              <input
                type="text"
                maxLength={120}
                placeholder="Role / label (optional)"
                value={newAdminNote}
                onChange={(e) => setNewAdminNote(e.target.value)}
                className="min-h-[38px] w-44 rounded-xl border border-white/10 bg-[#08090D] px-3 text-xs text-white placeholder-slate-500 focus:border-[#38BDF8] focus:outline-none"
              />
              <button
                type="submit"
                disabled={adminEmailBusy}
                className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#7C3AED] px-3.5 text-xs font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-50"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Add Admin Email</span>
              </button>
            </form>
          </div>

          {adminEmailSuccess && (
            <p className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
              {adminEmailSuccess}
            </p>
          )}
          {adminEmailError && (
            <p className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
              {adminEmailError}
            </p>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            {AUTHORIZED_ADMIN_EMAILS.map((primaryEmail) => (
              <div
                key={primaryEmail}
                className="inline-flex items-center gap-2 rounded-xl border border-[#38BDF8]/30 bg-[#08090D] px-3 py-1.5 text-xs text-slate-200"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-[#38BDF8]" />
                <span className="font-medium">{primaryEmail}</span>
                <span className="font-mono text-[10px] text-[#38BDF8]">Primary</span>
              </div>
            ))}

            {adminEmails.map((entry) => (
              <div
                key={entry.email}
                className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-[#08090D] px-3 py-1.5 text-xs text-slate-200"
              >
                <span className="font-medium">{entry.email}</span>
                {entry.note && (
                  <span className="text-[11px] text-slate-400">· {entry.note}</span>
                )}
                <button
                  type="button"
                  disabled={adminEmailBusy}
                  onClick={() => handleRemoveAdminEmail(entry.email)}
                  aria-label={`Remove ${entry.email} from admins`}
                  className="rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-red-300"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Catalog Table */}
        <section className="mt-8 rounded-2xl border border-white/8 bg-[#11131A]">
          <div className="flex flex-col gap-3 border-b border-white/8 p-4 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="font-display text-lg font-bold text-white">Catalog Management</h2>
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter catalog..."
              className="min-h-[40px] w-full rounded-xl border border-white/10 bg-[#08090D] px-3.5 text-sm text-white sm:w-64 focus:border-[#38BDF8] focus:outline-none"
            />
          </div>

          {loadingData ? (
            <div className="p-8 text-center text-sm text-slate-400">Loading catalog...</div>
          ) : visibleAdminMovies.length === 0 ? (
            <div className="p-12 text-center">
              <Upload className="mx-auto h-8 w-8 text-slate-500" />
              <p className="mt-3 font-display text-lg font-semibold text-white">
                No movies uploaded or linked yet
              </p>
              <p className="mt-1 text-sm text-slate-400">
                Click Upload / Link Movie to publish your first film to JaydFlix.
              </p>
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-5 min-h-[42px] rounded-xl bg-[#7C3AED] px-5 py-2 text-sm font-semibold text-white"
              >
                Upload or Link First Movie
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-white/8 text-xs text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Title</th>
                    <th className="px-4 py-3 font-medium">Genres</th>
                    <th className="px-4 py-3 font-medium text-right">Year</th>
                    <th className="px-4 py-3 font-medium text-right">Views</th>
                    <th className="px-4 py-3 font-medium text-right">Downloads</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/8">
                  {visibleAdminMovies.map((movie) => (
                    <tr key={movie.id} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3 font-medium text-white">
                        <div>{movie.title}</div>
                        <div className="font-mono text-xs text-slate-400 tabular-nums">
                          {formatDuration(movie.durationMinutes)} · {movie.quality} ·{' '}
                          {formatBytes(movie.fileSizeBytes)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-300">
                        {movie.genres.join(', ')}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-300 tabular-nums">
                        {movie.releaseYear}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-300 tabular-nums">
                        {movie.viewCount}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-300 tabular-nums">
                        {movie.downloadCount}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => quickToggle(movie, 'isPublished')}
                            className={`rounded-md px-2 py-1 font-medium ${
                              movie.isPublished
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-white/10 text-slate-400'
                            }`}
                          >
                            {movie.isPublished ? 'Published' : 'Draft'}
                          </button>
                          <button
                            type="button"
                            onClick={() => quickToggle(movie, 'isDownloadable')}
                            className={`rounded-md px-2 py-1 font-medium ${
                              movie.isDownloadable
                                ? 'bg-[#38BDF8]/15 text-[#38BDF8]'
                                : 'bg-white/10 text-slate-400'
                            }`}
                          >
                            {movie.isDownloadable ? 'DL On' : 'DL Off'}
                          </button>
                          <button
                            type="button"
                            onClick={() => quickToggle(movie, 'isFeatured')}
                            className={`rounded-md px-2 py-1 font-medium ${
                              movie.isFeatured
                                ? 'bg-[#7C3AED]/25 text-violet-200'
                                : 'bg-white/10 text-slate-400'
                            }`}
                          >
                            {movie.isFeatured ? 'Featured' : 'Standard'}
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => quickToggle(movie, 'isPublished')}
                            title={movie.isPublished ? 'Unpublish' : 'Publish'}
                            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-slate-300 hover:text-white"
                          >
                            {movie.isPublished ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(movie)}
                            title="Edit movie"
                            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-slate-300 hover:text-[#38BDF8]"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(movie)}
                            title="Delete movie"
                            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-slate-300 hover:text-red-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      {/* Upload / Edit Modal */}
      {editorOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <div className="relative max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/10 bg-[#11131A] p-6 shadow-2xl">
            <button
              type="button"
              onClick={handleCloseEditor}
              className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-white/5 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>

            <h2 className="font-display text-2xl font-bold text-white">
              {editingMovie ? 'Edit Movie' : 'Upload or Link Movie'}
            </h2>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-400 tabular-nums">
              <Link2 className="h-3.5 w-3.5 text-[#38BDF8]" />
              <span>
                Upload files directly (max {formatBytes(maxVideoBytes)}) or link any authorized https:// stream URL.
              </span>
            </p>

            {storageStatus && storageStatus.state !== 'ready' && (
              <div className="mt-3 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-100">
                {storageStatus.message}
              </div>
            )}

            {formError && (
              <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
                {formError}
              </div>
            )}

            <form onSubmit={submitMovieForm} className="mt-5 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Movie title
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#08090D] px-3.5 py-2.5 text-sm text-white focus:border-[#38BDF8] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Release year
                  </label>
                  <input
                    type="number"
                    required
                    min={1895}
                    max={2035}
                    value={releaseYear}
                    onChange={(e) => setReleaseYear(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#08090D] px-3.5 py-2.5 font-mono text-sm text-white focus:border-[#38BDF8] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Duration (minutes)
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={1000}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#08090D] px-3.5 py-2.5 font-mono text-sm text-white focus:border-[#38BDF8] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Video quality
                  </label>
                  <select
                    value={quality}
                    onChange={(e) => setQuality(e.target.value as '720p' | '1080p' | '4K')}
                    className="w-full rounded-xl border border-white/10 bg-[#08090D] px-3.5 py-2.5 text-sm text-white focus:border-[#38BDF8] focus:outline-none"
                  >
                    <option value="720p">720p HD</option>
                    <option value="1080p">1080p Full HD</option>
                    <option value="4K">4K Ultra HD</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Subtitle language
                  </label>
                  <input
                    type="text"
                    value={subtitleLabel}
                    onChange={(e) => setSubtitleLabel(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#08090D] px-3.5 py-2.5 text-sm text-white focus:border-[#38BDF8] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Genres
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {availableGenres.map((g) => {
                    const active = selectedGenres.includes(g);
                    return (
                      <button
                        key={g}
                        type="button"
                        onClick={() => toggleGenre(g)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                          active
                            ? 'bg-[#7C3AED] text-white'
                            : 'border border-white/10 bg-[#08090D] text-slate-400 hover:text-white'
                        }`}
                      >
                        {g}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Description / Synopsis
                </label>
                <textarea
                  required
                  minLength={10}
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#08090D] px-3.5 py-2.5 text-sm text-white focus:border-[#38BDF8] focus:outline-none"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-[#08090D] p-3.5">
                  <label className="block text-xs font-medium text-slate-300">
                    Movie Video File (MP4/WebM/MOV/M4V · Max {formatBytes(maxVideoBytes)})
                  </label>
                  <input
                    type="file"
                    disabled={submitting}
                    accept="video/mp4,video/webm,video/quicktime,video/x-m4v,.mp4,.webm,.mov,.m4v"
                    onChange={(e) => handleFileChange('video', e.target.files?.[0] || null)}
                    className="mt-2 w-full text-xs text-slate-400 file:mr-3 file:rounded-lg file:border-0 file:bg-[#7C3AED] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white disabled:opacity-60"
                  />
                  {videoFile && (
                    <p className="mt-1.5 font-mono text-[11px] text-slate-400 tabular-nums truncate">
                      {videoFile.name} ({formatBytes(videoFile.size)})
                    </p>
                  )}
                  <input
                    type="text"
                    placeholder="Or paste https:// video URL (MP4, HLS .m3u8, YouTube, Drive, Vimeo, Embed)"
                    value={videoUrl}
                    onChange={(e) => setVideoUrl(extractMediaUrlInput(e.target.value))}
                    className="mt-2.5 w-full rounded-lg border border-white/10 bg-[#11131A] px-2.5 py-1.5 text-xs text-white placeholder-slate-500"
                  />
                  {detectedVideoSource && (
                    <p
                      className={`mt-1.5 text-[11px] ${
                        detectedVideoSource.kind === 'invalid'
                          ? 'text-red-300'
                          : 'text-[#38BDF8]'
                      }`}
                    >
                      Detected: {detectedVideoSource.label}
                    </p>
                  )}
                </div>

                <div className="rounded-xl border border-white/10 bg-[#08090D] p-3.5">
                  <label className="block text-xs font-medium text-slate-300">
                    Movie Poster (JPG/PNG/WebP · Max 15 MB)
                  </label>
                  <input
                    type="file"
                    disabled={submitting}
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => handleFileChange('poster', e.target.files?.[0] || null)}
                    className="mt-2 w-full text-xs text-slate-400 file:mr-3 file:rounded-lg file:border-0 file:bg-[#151822] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
                  />
                  {posterFile && (
                    <p className="mt-1.5 font-mono text-[11px] text-slate-400 tabular-nums truncate">
                      {posterFile.name} ({formatBytes(posterFile.size)})
                    </p>
                  )}
                  <input
                    type="url"
                    placeholder="Or authorized https:// poster URL"
                    value={posterUrl}
                    onChange={(e) => setPosterUrl(e.target.value)}
                    className="mt-2.5 w-full rounded-lg border border-white/10 bg-[#11131A] px-2.5 py-1.5 text-xs text-white placeholder-slate-500"
                  />
                </div>

                <div className="rounded-xl border border-white/10 bg-[#08090D] p-3.5">
                  <label className="block text-xs font-medium text-slate-300">
                    Trailer Video (Optional · Resumable)
                  </label>
                  <input
                    type="file"
                    disabled={submitting}
                    accept="video/mp4,video/webm,video/quicktime,video/x-m4v,.mp4,.webm,.mov,.m4v"
                    onChange={(e) => handleFileChange('trailer', e.target.files?.[0] || null)}
                    className="mt-2 w-full text-xs text-slate-400 file:mr-3 file:rounded-lg file:border-0 file:bg-[#151822] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
                  />
                  {trailerFile && (
                    <p className="mt-1.5 font-mono text-[11px] text-slate-400 tabular-nums truncate">
                      {trailerFile.name} ({formatBytes(trailerFile.size)})
                    </p>
                  )}
                  <input
                    type="text"
                    placeholder="Or paste https:// trailer URL (YouTube, Vimeo, Drive, MP4)"
                    value={trailerUrl}
                    onChange={(e) => setTrailerUrl(extractMediaUrlInput(e.target.value))}
                    className="mt-2.5 w-full rounded-lg border border-white/10 bg-[#11131A] px-2.5 py-1.5 text-xs text-white placeholder-slate-500"
                  />
                  {detectedTrailerSource && (
                    <p
                      className={`mt-1.5 text-[11px] ${
                        detectedTrailerSource.kind === 'invalid'
                          ? 'text-red-300'
                          : 'text-[#38BDF8]'
                      }`}
                    >
                      Detected: {detectedTrailerSource.label}
                    </p>
                  )}
                </div>

                <div className="rounded-xl border border-white/10 bg-[#08090D] p-3.5">
                  <label className="block text-xs font-medium text-slate-300">
                    Subtitles Track (.vtt Optional · Max 5 MB)
                  </label>
                  <input
                    type="file"
                    disabled={submitting}
                    accept=".vtt,text/vtt"
                    onChange={(e) => handleFileChange('subtitle', e.target.files?.[0] || null)}
                    className="mt-2 w-full text-xs text-slate-400 file:mr-3 file:rounded-lg file:border-0 file:bg-[#151822] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
                  />
                  {subtitleFile && (
                    <p className="mt-1.5 font-mono text-[11px] text-slate-400 tabular-nums truncate">
                      {subtitleFile.name} ({formatBytes(subtitleFile.size)})
                    </p>
                  )}
                  <input
                    type="url"
                    placeholder="Or authorized https:// .vtt URL"
                    value={subtitleUrl}
                    onChange={(e) => setSubtitleUrl(e.target.value)}
                    className="mt-2.5 w-full rounded-lg border border-white/10 bg-[#11131A] px-2.5 py-1.5 text-xs text-white placeholder-slate-500"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-xs text-slate-300">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isPublished}
                    onChange={(e) => setIsPublished(e.target.checked)}
                    className="h-4 w-4 accent-[#7C3AED]"
                  />
                  <span>Publish immediately</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isFeatured}
                    onChange={(e) => setIsFeatured(e.target.checked)}
                    className="h-4 w-4 accent-[#7C3AED]"
                  />
                  <span>Feature on Home Banner</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isDownloadable}
                    onChange={(e) => setIsDownloadable(e.target.checked)}
                    className="h-4 w-4 accent-[#38BDF8]"
                  />
                  <span>Allow authorized downloads</span>
                </label>
              </div>

              {videoProgress && videoProgress.status !== 'idle' && videoProgress.status !== 'cancelled' && (
                <UploadTelemetryCard
                  label="Feature Video Upload"
                  progress={videoProgress}
                  onPause={() => {
                    videoUploaderRef.current?.pause();
                    setSubmitting(false);
                  }}
                  onResume={runMovieUploadAndCommit}
                  onCancel={() => {
                    handleFileChange('video', null);
                    setSubmitting(false);
                  }}
                />
              )}

              {trailerProgress && trailerProgress.status !== 'idle' && trailerProgress.status !== 'cancelled' && (
                <UploadTelemetryCard
                  label="Trailer Upload"
                  progress={trailerProgress}
                  onPause={() => {
                    trailerUploaderRef.current?.pause();
                    setSubmitting(false);
                  }}
                  onResume={runMovieUploadAndCommit}
                  onCancel={() => {
                    handleFileChange('trailer', null);
                    setSubmitting(false);
                  }}
                />
              )}

              {posterProgress && posterProgress.status !== 'idle' && posterProgress.status !== 'cancelled' && (
                <UploadTelemetryCard
                  label="Poster Image Upload"
                  progress={posterProgress}
                  onPause={() => {
                    posterUploaderRef.current?.pause();
                    setSubmitting(false);
                  }}
                  onResume={runMovieUploadAndCommit}
                  onCancel={() => {
                    handleFileChange('poster', null);
                    setSubmitting(false);
                  }}
                />
              )}

              {subtitleProgress && subtitleProgress.status !== 'idle' && subtitleProgress.status !== 'cancelled' && (
                <UploadTelemetryCard
                  label="Subtitles Track Upload"
                  progress={subtitleProgress}
                  onPause={() => {
                    subtitleUploaderRef.current?.pause();
                    setSubmitting(false);
                  }}
                  onResume={runMovieUploadAndCommit}
                  onCancel={() => {
                    handleFileChange('subtitle', null);
                    setSubmitting(false);
                  }}
                />
              )}

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleCloseEditor}
                  className="min-h-[42px] rounded-xl border border-white/12 px-4 py-2 text-sm text-slate-300 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[42px] rounded-xl bg-[#7C3AED] px-6 py-2 text-sm font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-50"
                >
                  {submitting
                    ? 'Uploading & Saving...'
                    : videoProgress?.status === 'paused' || videoProgress?.status === 'error'
                    ? 'Resume & Publish'
                    : editingMovie
                    ? 'Save Changes'
                    : 'Upload & Publish'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function StatTile({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-2xl border border-white/8 bg-[#11131A] p-4">
      <p className="text-xs text-slate-400">{label}</p>
      <p className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">{value}</p>
    </div>
  );
}

function UploadTelemetryCard({
  label,
  progress,
  onPause,
  onResume,
  onCancel,
}: {
  label: string;
  progress: MediaUploadProgress;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
}) {
  const isUploading = progress.status === 'uploading';
  const canResume = progress.status === 'paused' || progress.status === 'error';

  return (
    <div className="rounded-xl border border-white/10 bg-[#08090D] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-white">{label}</p>
          <p className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
            {formatBytes(progress.uploadedBytes)} / {formatBytes(progress.totalBytes)}
            {isUploading && (
              <>
                {' · '}
                {formatSpeed(progress.speedBytesPerSec)}
                {' · '}
                {formatEta(progress.etaSeconds)}
              </>
            )}
            {progress.status === 'completed' && ' · Complete'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-semibold text-[#38BDF8] tabular-nums">
            {progress.percentage}%
          </span>

          {isUploading && (
            <button
              type="button"
              onClick={onPause}
              className="flex h-8 items-center gap-1 rounded-lg border border-white/15 px-2.5 text-xs text-slate-200 hover:bg-white/5"
            >
              <Pause className="h-3.5 w-3.5" />
              <span>Pause</span>
            </button>
          )}

          {canResume && (
            <button
              type="button"
              onClick={onResume}
              className="flex h-8 items-center gap-1 rounded-lg bg-[#7C3AED] px-2.5 text-xs font-semibold text-white hover:bg-[#6D28D9]"
            >
              {progress.status === 'error' ? (
                <RotateCcw className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              <span>{progress.status === 'error' ? 'Retry' : 'Resume'}</span>
            </button>
          )}

          {progress.status !== 'completed' && (
            <button
              type="button"
              onClick={onCancel}
              className="flex h-8 items-center gap-1 rounded-lg border border-red-500/30 px-2.5 text-xs text-red-300 hover:bg-red-500/10"
            >
              <X className="h-3.5 w-3.5" />
              <span>Cancel</span>
            </button>
          )}
        </div>
      </div>

      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
        <div
          className={`h-full transition-all duration-150 ${
            progress.status === 'error'
              ? 'bg-red-500'
              : 'bg-gradient-to-r from-[#7C3AED] to-[#38BDF8]'
          }`}
          style={{ width: `${progress.percentage}%` }}
        />
      </div>

      {progress.errorMessage && (
        <p className="mt-2 text-xs text-amber-300">{progress.errorMessage}</p>
      )}
    </div>
  );
}
