import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  JAYDFLIX_GENRES,
  type AdminEmailEntry,
  type AdminStats,
  type CategoryItem,
  type DownloadRecord,
  type HistoryMovie,
  type Movie,
  type UserLibrary,
  type UserProfile,
} from '../types';
import {
  AUTHORIZED_ADMIN_EMAILS,
  auth,
  db,
  firebaseConfigStatus,
  handleFirestoreError,
  isAuthorizedAdminEmail,
  OperationType,
} from './firebase';
import { deleteStorageObjectSafe } from './firebaseStorageUploader';
import { extractMediaUrlInput, isValidSecureMediaUrl } from './mediaSource';

export function slugifyText(input: string, maxLen = 40): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen);
  return cleaned || 'item';
}

export function isValidHttpsUrl(url: string): boolean {
  return isValidSecureMediaUrl(url);
}

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (val && typeof (val as any).toDate === 'function') {
    return (val as any).toDate().toISOString();
  }
  if (typeof val === 'string' && val) {
    return val;
  }
  return new Date().toISOString();
}

async function callAuthenticatedApi<T = any>(
  url: string,
  init: RequestInit = {}
): Promise<{ ok: true; data: T } | { ok: false; fallbackToClient: boolean }> {
  const current = auth.currentUser;
  if (!current) {
    return { ok: false, fallbackToClient: true };
  }

  const token = await current.getIdToken().catch(() => '');
  if (!token) {
    return { ok: false, fallbackToClient: true };
  }

  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetch(url, { ...init, headers });
  } catch {
    return { ok: false, fallbackToClient: true };
  }

  const payload = await res.json().catch(() => null);

  if (res.ok) {
    return { ok: true, data: payload as T };
  }

  if (res.status === 503 && payload?.code === 'ADMIN_SDK_UNCONFIGURED') {
    return { ok: false, fallbackToClient: true };
  }

  throw new Error(payload?.error || `Server request failed (${res.status}).`);
}

function mapDocToMovie(id: string, data: Record<string, any>): Movie {
  return {
    id,
    title: String(data.title || ''),
    slug: String(data.slug || ''),
    description: String(data.description || ''),
    releaseYear: Number(data.releaseYear || new Date().getFullYear()),
    durationMinutes: Number(data.durationMinutes || 0),
    genres: Array.isArray(data.genres) ? data.genres.map(String) : [],
    quality: String(data.quality || '1080p'),
    fileSizeBytes: Number(data.fileSizeBytes || 0),
    posterUrl:
      typeof data.posterUrl === 'string' && data.posterUrl ? data.posterUrl : null,
    streamUrl: String(data.streamUrl || ''),
    trailerUrl:
      typeof data.trailerUrl === 'string' && data.trailerUrl ? data.trailerUrl : null,
    subtitleUrl:
      typeof data.subtitleUrl === 'string' && data.subtitleUrl
        ? data.subtitleUrl
        : null,
    subtitleLabel: String(data.subtitleLabel || 'English'),
    videoStoragePath:
      typeof data.videoStoragePath === 'string' ? data.videoStoragePath : null,
    posterStoragePath:
      typeof data.posterStoragePath === 'string' ? data.posterStoragePath : null,
    trailerStoragePath:
      typeof data.trailerStoragePath === 'string' ? data.trailerStoragePath : null,
    subtitleStoragePath:
      typeof data.subtitleStoragePath === 'string'
        ? data.subtitleStoragePath
        : null,
    uploadedByUid:
      typeof data.uploadedByUid === 'string' ? data.uploadedByUid : null,
    isPublished: Boolean(data.isPublished),
    isFeatured: Boolean(data.isFeatured),
    isDownloadable: Boolean(data.isDownloadable),
    viewCount: Number(data.viewCount || 0),
    downloadCount: Number(data.downloadCount || 0),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

// ============================================================================
// USER PROFILES & ADMIN VERIFICATION
// ============================================================================

export async function syncUserProfileToFirestore(
  fbUser: User,
  hasServerAdminClaim = false
): Promise<UserProfile> {
  const email = (fbUser.email || '').trim();
  const emailVerified = Boolean(fbUser.emailVerified);
  const authProvider: 'google' | 'email' = fbUser.providerData.some(
    (p) => p.providerId === 'google.com'
  )
    ? 'google'
    : 'email';

  const rawName = String(
    fbUser.displayName || email.split('@')[0] || 'Viewer'
  ).trim();
  const safeDisplayName = (
    rawName.length >= 2 ? rawName : `${rawName} Viewer`
  ).slice(0, 80);
  const safeAvatar =
    typeof fbUser.photoURL === 'string' && fbUser.photoURL.startsWith('https://')
      ? fbUser.photoURL.slice(0, 500)
      : null;

  const userDocPath = `users/${fbUser.uid}`;
  const adminDocPath = `admins/${fbUser.uid}`;
  const normalizedEmail = email.toLowerCase();

  let profileData: Record<string, any> | null = null;

  try {
    const userSnap = await getDoc(doc(db, 'users', fbUser.uid));
    if (!userSnap.exists()) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'users', fbUser.uid), {
        uid: fbUser.uid,
        displayName: safeDisplayName,
        avatarUrl: safeAvatar,
        role: 'user',
        authProvider,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (email) {
        batch.set(doc(db, 'users', fbUser.uid, 'private', 'info'), {
          uid: fbUser.uid,
          email,
          emailVerified,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      profileData = {
        displayName: safeDisplayName,
        avatarUrl: safeAvatar,
      };
    } else {
      profileData = userSnap.data();
      if (!profileData.avatarUrl && safeAvatar) {
        await updateDoc(doc(db, 'users', fbUser.uid), {
          avatarUrl: safeAvatar,
          updatedAt: serverTimestamp(),
        });
      }

      if (email) {
        const privateSnap = await getDoc(doc(db, 'users', fbUser.uid, 'private', 'info'));
        if (!privateSnap.exists()) {
          await setDoc(doc(db, 'users', fbUser.uid, 'private', 'info'), {
            uid: fbUser.uid,
            email,
            emailVerified,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const pData = privateSnap.data();
          if (pData.email !== email || pData.emailVerified !== emailVerified) {
            await updateDoc(doc(db, 'users', fbUser.uid, 'private', 'info'), {
              email,
              emailVerified,
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userDocPath);
  }

  let isAdmin =
    Boolean(hasServerAdminClaim && emailVerified) ||
    isAuthorizedAdminEmail(email, emailVerified);

  if (!isAdmin && emailVerified) {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', fbUser.uid));
      if (adminSnap.exists()) {
        isAdmin = true;
      } else if (normalizedEmail) {
        const allowSnap = await getDoc(doc(db, 'adminEmails', normalizedEmail));
        if (allowSnap.exists()) {
          isAdmin = true;
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, adminDocPath);
    }
  } else if (isAdmin && emailVerified) {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', fbUser.uid));
      if (!adminSnap.exists()) {
        await setDoc(doc(db, 'admins', fbUser.uid), {
          uid: fbUser.uid,
          email,
          createdAt: serverTimestamp(),
        });
      }
    } catch {
      // Server claim / token admin access remains active
    }
  }

  return {
    id: fbUser.uid,
    uid: fbUser.uid,
    email,
    displayName: String(profileData?.displayName || safeDisplayName),
    avatarUrl:
      typeof profileData?.avatarUrl === 'string' && profileData.avatarUrl
        ? profileData.avatarUrl
        : safeAvatar,
    role: isAdmin ? 'admin' : 'user',
    emailVerified,
    authProvider,
  };
}

export async function updateUserDisplayNameInFirestore(
  uid: string,
  displayName: string
): Promise<void> {
  const cleanName = displayName.trim().slice(0, 80);
  if (cleanName.length < 2) {
    throw new Error('Display name must be at least 2 characters.');
  }

  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================================
// CATEGORIES
// ============================================================================

export function getDefaultCategories(): CategoryItem[] {
  return JAYDFLIX_GENRES.map((name, idx) => ({
    id: slugifyText(name, 40),
    name,
    slug: slugifyText(name, 40),
    sortOrder: idx + 1,
  }));
}

export async function fetchCategories(): Promise<CategoryItem[]> {
  if (!firebaseConfigStatus.valid) {
    return getDefaultCategories();
  }
  const path = 'categories';
  try {
    const q = query(collection(db, path), where('sortOrder', '>=', 0));
    const snap = await getDocs(q);
    if (snap.empty) {
      return getDefaultCategories();
    }

    const items = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name || ''),
        slug: String(data.slug || d.id),
        sortOrder: Number(data.sortOrder || 0),
      };
    });

    return items.sort(
      (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertCategoryInFirestore(
  name: string,
  sortOrder: number,
  existingId?: string
): Promise<void> {
  const cleanName = name.trim().slice(0, 40);
  if (cleanName.length < 2) {
    throw new Error('Category name must be at least 2 characters.');
  }

  const apiRes = await callAuthenticatedApi('/api/admin/manage', {
    method: 'POST',
    body: JSON.stringify({
      resource: 'category',
      name: cleanName,
      sortOrder,
      existingId,
    }),
  });
  if (apiRes.ok) return;

  const slug = slugifyText(cleanName, 40);
  const clampedSort = Math.max(0, Math.min(1000, Math.floor(sortOrder || 0)));
  const docId = existingId || slug;
  const path = `categories/${docId}`;

  try {
    const ref = doc(db, 'categories', docId);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        name: cleanName,
        slug,
        sortOrder: clampedSort,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        name: cleanName,
        slug,
        sortOrder: clampedSort,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCategoryInFirestore(categoryId: string): Promise<void> {
  const apiRes = await callAuthenticatedApi('/api/admin/manage', {
    method: 'DELETE',
    body: JSON.stringify({
      resource: 'category',
      categoryId,
    }),
  });
  if (apiRes.ok) return;

  const path = `categories/${categoryId}`;
  try {
    await deleteDoc(doc(db, 'categories', categoryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// PUBLIC CATALOG & RECOMMENDATIONS
// ============================================================================

export function subscribePublishedMovies(
  onData: (movies: Movie[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!firebaseConfigStatus.valid) {
    onData([]);
    return () => {};
  }

  const path = 'movies';
  const q = query(collection(db, path), where('isPublished', '==', true));

  const unsubscribe = onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapDocToMovie(d.id, d.data()))
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrappedErr) {
        if (onError) onError(wrappedErr);
      }
    }
  );

  return unsubscribe;
}

export async function fetchPublishedMovieDetail(
  movieId: string,
  allPublished: Movie[]
): Promise<{ movie: Movie | null; related: Movie[] }> {
  const path = `movies/${movieId}`;
  try {
    const snap = await getDoc(doc(db, 'movies', movieId));
    if (!snap.exists()) {
      return { movie: null, related: [] };
    }

    const movie = mapDocToMovie(snap.id, snap.data());
    if (!movie.isPublished) {
      return { movie: null, related: [] };
    }

    const genreSet = new Set(movie.genres);
    const related = allPublished
      .filter((peer) => peer.id !== movie.id && peer.genres.some((g) => genreSet.has(g)))
      .slice(0, 6);

    return { movie, related };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function computeRecommendations(
  publishedMovies: Movie[],
  watchHistory: HistoryMovie[]
): Movie[] {
  if (publishedMovies.length === 0) return [];
  if (watchHistory.length === 0) {
    return [...publishedMovies]
      .sort((a, b) => b.viewCount - a.viewCount)
      .slice(0, 8);
  }
  const watchedIds = new Set(watchHistory.map((h) => h.id));
  const genreScore = new Map<string, number>();
  for (const item of watchHistory) {
    for (const g of item.genres) {
      genreScore.set(g, (genreScore.get(g) || 0) + 1);
    }
  }
  return publishedMovies
    .filter((m) => !watchedIds.has(m.id))
    .map((m) => ({
      movie: m,
      score: m.genres.reduce((acc, g) => acc + (genreScore.get(g) || 0), 0),
    }))
    .sort((a, b) => b.score - a.score || b.movie.viewCount - a.movie.viewCount)
    .slice(0, 8)
    .map((entry) => entry.movie);
}

export async function incrementMovieViewInFirestore(movieId: string): Promise<void> {
  if (!auth.currentUser || auth.currentUser.isAnonymous) {
    return;
  }

  try {
    const apiRes = await callAuthenticatedApi('/api/stats', {
      method: 'POST',
      body: JSON.stringify({ type: 'view', movieId }),
    });
    if (apiRes.ok) return;
  } catch {
    return;
  }

  const path = `movies/${movieId}`;
  try {
    await updateDoc(doc(db, 'movies', movieId), {
      viewCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================================
// USER LIBRARY (WATCHLIST, WATCH HISTORY, DOWNLOADS)
// ============================================================================

export async function fetchUserLibraryFromFirestore(
  uid: string,
  knownMovies: Movie[]
): Promise<UserLibrary> {
  const movieMap = new Map<string, Movie>(knownMovies.map((m) => [m.id, m]));

  const watchlistPath = `users/${uid}/watchlist`;
  const historyPath = `users/${uid}/watchHistory`;
  const downloadsPath = `users/${uid}/downloads`;

  const [watchlistSnap, historySnap, downloadsSnap] = await Promise.all([
    getDocs(query(collection(db, watchlistPath), where('userId', '==', uid))).catch(
      (err) => handleFirestoreError(err, OperationType.LIST, watchlistPath)
    ),
    getDocs(query(collection(db, historyPath), where('userId', '==', uid))).catch(
      (err) => handleFirestoreError(err, OperationType.LIST, historyPath)
    ),
    getDocs(query(collection(db, downloadsPath), where('userId', '==', uid))).catch(
      (err) => handleFirestoreError(err, OperationType.LIST, downloadsPath)
    ),
  ]);

  const resolveMovie = async (movieId: string): Promise<Movie | null> => {
    const cached = movieMap.get(movieId);
    if (cached) return cached;
    try {
      const snap = await getDoc(doc(db, 'movies', movieId));
      if (snap.exists()) {
        const mapped = mapDocToMovie(snap.id, snap.data());
        movieMap.set(movieId, mapped);
        return mapped;
      }
    } catch {
      // Ignore missing or restricted draft movie
    }
    return null;
  };

  const watchlist: Array<Movie & { addedAt: string }> = [];
  for (const d of watchlistSnap.docs) {
    const row = d.data();
    const movie = await resolveMovie(String(row.movieId || d.id));
    if (movie && movie.isPublished) {
      watchlist.push({
        ...movie,
        addedAt: toIsoString(row.addedAt),
      });
    }
  }
  watchlist.sort(
    (a, b) => new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime()
  );

  const watchHistory: HistoryMovie[] = [];
  for (const d of historySnap.docs) {
    const row = d.data();
    const movie = await resolveMovie(String(row.movieId || d.id));
    if (movie && movie.isPublished) {
      watchHistory.push({
        ...movie,
        progressSeconds: Number(row.progressSeconds || 0),
        durationSeconds: Number(row.durationSeconds || 0),
        completed: Boolean(row.completed),
        lastWatchedAt: toIsoString(row.lastWatchedAt),
      });
    }
  }
  watchHistory.sort(
    (a, b) =>
      new Date(b.lastWatchedAt).getTime() - new Date(a.lastWatchedAt).getTime()
  );

  const continueWatching = watchHistory.filter(
    (h) => !h.completed && h.progressSeconds >= 10
  );

  const downloads: DownloadRecord[] = [];
  for (const d of downloadsSnap.docs) {
    const row = d.data();
    const movie = await resolveMovie(String(row.movieId || ''));
    if (movie) {
      downloads.push({
        downloadId: d.id,
        quality: String(row.quality || movie.quality),
        fileSizeBytes: Number(row.fileSizeBytes || movie.fileSizeBytes || 0),
        downloadedAt: toIsoString(row.downloadedAt),
        movie,
      });
    }
  }
  downloads.sort(
    (a, b) =>
      new Date(b.downloadedAt).getTime() - new Date(a.downloadedAt).getTime()
  );

  return { watchlist, continueWatching, watchHistory, downloads };
}

export async function toggleWatchlistInFirestore(
  uid: string,
  movieId: string,
  currentlySaved: boolean
): Promise<boolean> {
  const path = `users/${uid}/watchlist/${movieId}`;
  try {
    const ref = doc(db, 'users', uid, 'watchlist', movieId);
    if (currentlySaved) {
      await deleteDoc(ref);
      return false;
    }
    await setDoc(ref, {
      userId: uid,
      movieId,
      addedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(
      error,
      currentlySaved ? OperationType.DELETE : OperationType.CREATE,
      path
    );
  }
}

export async function upsertWatchHistoryInFirestore(
  uid: string,
  movieId: string,
  progressSeconds: number,
  durationSeconds: number
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.isAnonymous) {
    return;
  }

  const clampedDuration = Math.max(0, Math.min(86400, Math.floor(durationSeconds)));
  const clampedProgress = Math.max(0, Math.min(86400, Math.floor(progressSeconds)));

  try {
    const apiRes = await callAuthenticatedApi('/api/stats', {
      method: 'POST',
      body: JSON.stringify({
        type: 'progress',
        movieId,
        progressSeconds: clampedProgress,
        durationSeconds: clampedDuration,
      }),
    });
    if (apiRes.ok) return;
  } catch {
    return;
  }

  const completed =
    clampedDuration > 0 && clampedProgress / clampedDuration >= 0.92;

  const path = `users/${uid}/watchHistory/${movieId}`;
  try {
    const ref = doc(db, 'users', uid, 'watchHistory', movieId);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        progressSeconds: clampedProgress,
        durationSeconds: clampedDuration,
        completed,
        lastWatchedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        userId: uid,
        movieId,
        progressSeconds: clampedProgress,
        durationSeconds: clampedDuration,
        completed,
        createdAt: serverTimestamp(),
        lastWatchedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recordAuthorizedDownloadInFirestore(
  uid: string,
  movie: Movie
): Promise<void> {
  const apiRes = await callAuthenticatedApi('/api/stats', {
    method: 'POST',
    body: JSON.stringify({
      type: 'download',
      movieId: movie.id,
    }),
  });
  if (apiRes.ok) return;

  const quality: '720p' | '1080p' | '4K' = ['720p', '1080p', '4K'].includes(
    movie.quality
  )
    ? (movie.quality as '720p' | '1080p' | '4K')
    : '1080p';
  const fileSizeBytes = Math.max(0, Math.floor(movie.fileSizeBytes || 0));

  const downloadRef = doc(collection(db, 'users', uid, 'downloads'));
  const movieRef = doc(db, 'movies', movie.id);
  const path = `users/${uid}/downloads/${downloadRef.id}`;

  try {
    const batch = writeBatch(db);
    batch.set(downloadRef, {
      userId: uid,
      movieId: movie.id,
      movieTitle: movie.title.trim().slice(0, 160),
      quality,
      fileSizeBytes,
      downloadedAt: serverTimestamp(),
    });
    batch.update(movieRef, {
      downloadCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ============================================================================
// ADMIN CRUD & ANALYTICS (SERVER-FIRST VIA VERCEL ADMIN SDK API)
// ============================================================================

export interface MovieMutationPayload {
  title: string;
  description: string;
  releaseYear: number;
  durationMinutes: number;
  genres: string[];
  quality: '720p' | '1080p' | '4K';
  fileSizeBytes: number;
  streamUrl: string;
  posterUrl: string | null;
  trailerUrl: string | null;
  subtitleUrl: string | null;
  subtitleLabel: string;
  videoStoragePath: string | null;
  posterStoragePath: string | null;
  trailerStoragePath: string | null;
  subtitleStoragePath: string | null;
  isPublished: boolean;
  isFeatured: boolean;
  isDownloadable: boolean;
}

function validateMoviePayload(payload: MovieMutationPayload) {
  const title = payload.title.trim().slice(0, 160);
  if (title.length < 1) throw new Error('Movie title is required.');

  const description = payload.description.trim().slice(0, 3000);
  if (description.length < 10) {
    throw new Error('Description must be at least 10 characters.');
  }

  const releaseYear = Math.floor(Number(payload.releaseYear));
  if (!Number.isFinite(releaseYear) || releaseYear < 1895 || releaseYear > 2035) {
    throw new Error('Enter a valid release year (1895–2035).');
  }

  const durationMinutes = Math.floor(Number(payload.durationMinutes));
  if (
    !Number.isFinite(durationMinutes) ||
    durationMinutes < 1 ||
    durationMinutes > 1000
  ) {
    throw new Error('Enter a valid duration in minutes (1–1000).');
  }

  const genres = Array.from(
    new Set(
      payload.genres
        .map((g) => g.trim())
        .filter((g) => g.length >= 2 && g.length <= 40)
    )
  ).slice(0, 9);
  if (genres.length === 0) throw new Error('Select at least one movie genre.');

  const streamUrl = extractMediaUrlInput(payload.streamUrl);
  if (!isValidHttpsUrl(streamUrl) || streamUrl.length > 2000) {
    throw new Error('A valid https:// video stream URL is required.');
  }

  const posterUrl = payload.posterUrl?.trim() ? payload.posterUrl.trim() : null;
  if (posterUrl && (!isValidHttpsUrl(posterUrl) || posterUrl.length > 2000)) {
    throw new Error('Poster URL must be a valid https:// URL.');
  }

  const rawTrailer = payload.trailerUrl?.trim()
    ? extractMediaUrlInput(payload.trailerUrl)
    : null;
  const trailerUrl = rawTrailer || null;
  if (trailerUrl && (!isValidHttpsUrl(trailerUrl) || trailerUrl.length > 2000)) {
    throw new Error('Trailer URL must be a valid https:// URL.');
  }

  const subtitleUrl = payload.subtitleUrl?.trim() ? payload.subtitleUrl.trim() : null;
  if (subtitleUrl && (!isValidHttpsUrl(subtitleUrl) || subtitleUrl.length > 2000)) {
    throw new Error('Subtitle URL must be a valid https:// URL.');
  }

  const subtitleLabel = payload.subtitleLabel.trim().slice(0, 40) || 'English';
  const quality: '720p' | '1080p' | '4K' = ['720p', '1080p', '4K'].includes(
    payload.quality
  )
    ? payload.quality
    : '1080p';

  const fileSizeBytes = Math.max(0, Math.floor(Number(payload.fileSizeBytes) || 0));

  return {
    title,
    description,
    releaseYear,
    durationMinutes,
    genres,
    quality,
    fileSizeBytes,
    streamUrl,
    posterUrl,
    trailerUrl,
    subtitleUrl,
    subtitleLabel,
    videoStoragePath: payload.videoStoragePath || null,
    posterStoragePath: payload.posterStoragePath || null,
    trailerStoragePath: payload.trailerStoragePath || null,
    subtitleStoragePath: payload.subtitleStoragePath || null,
    isPublished: Boolean(payload.isPublished),
    isFeatured: Boolean(payload.isFeatured),
    isDownloadable: Boolean(payload.isDownloadable),
  };
}

export async function fetchAdminMoviesAndStats(): Promise<{
  stats: AdminStats;
  movies: Movie[];
  categories: CategoryItem[];
  adminEmails?: AdminEmailEntry[];
}> {
  const apiRes = await callAuthenticatedApi<{
    stats: AdminStats;
    movies: Movie[];
    categories: CategoryItem[];
    adminEmails: AdminEmailEntry[];
  }>('/api/movies', { method: 'GET' });

  if (apiRes.ok) {
    return {
      stats: apiRes.data.stats,
      movies: apiRes.data.movies,
      categories: apiRes.data.categories?.length
        ? apiRes.data.categories
        : getDefaultCategories(),
      adminEmails: apiRes.data.adminEmails,
    };
  }

  const current = auth.currentUser;
  const isBootstrap = isAuthorizedAdminEmail(current?.email, current?.emailVerified);

  let moviesDocs: Array<{ id: string; data: Record<string, any> }> = [];
  if (isBootstrap) {
    const moviesSnap = await getDocs(collection(db, 'movies')).catch((err) =>
      handleFirestoreError(err, OperationType.LIST, 'movies')
    );
    moviesDocs = moviesSnap.docs.map((d) => ({ id: d.id, data: d.data() }));
  } else {
    const publishedPromise = getDocs(
      query(collection(db, 'movies'), where('isPublished', '==', true))
    ).catch((err) => handleFirestoreError(err, OperationType.LIST, 'movies'));

    const ownDraftsPromise = current?.uid
      ? getDocs(
          query(collection(db, 'movies'), where('uploadedByUid', '==', current.uid))
        ).catch(() => null)
      : Promise.resolve(null);

    const [pubSnap, ownSnap] = await Promise.all([publishedPromise, ownDraftsPromise]);
    const merged = new Map<string, Record<string, any>>();
    for (const d of pubSnap.docs) {
      merged.set(d.id, d.data());
    }
    if (ownSnap) {
      for (const d of ownSnap.docs) {
        merged.set(d.id, d.data());
      }
    }
    moviesDocs = Array.from(merged.entries()).map(([id, data]) => ({ id, data }));
  }

  let totalUsers: number | null = null;
  if (isBootstrap) {
    try {
      const usersSnap = await getDocs(collection(db, 'users'));
      totalUsers = usersSnap.size;
    } catch {
      totalUsers = null;
    }
  }

  const categories = await fetchCategories();

  const moviesList = moviesDocs
    .map((d) => mapDocToMovie(d.id, d.data))
    .sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

  const stats: AdminStats = {
    totalMovies: moviesList.length,
    publishedMovies: moviesList.filter((m) => m.isPublished).length,
    totalUsers,
    totalViews: moviesList.reduce((sum, m) => sum + m.viewCount, 0),
    totalDownloads: moviesList.reduce((sum, m) => sum + m.downloadCount, 0),
  };

  return { stats, movies: moviesList, categories };
}

export async function fetchAdminEmailsFromFirestore(): Promise<AdminEmailEntry[]> {
  const current = auth.currentUser;
  if (!current) return [];
  const isBootstrap = isAuthorizedAdminEmail(current.email, current.emailVerified);
  const path = 'adminEmails';

  const entriesMap = new Map<string, AdminEmailEntry>();
  const mapEntry = (id: string, data: Record<string, any>): AdminEmailEntry => ({
    email: String(data.email || id).toLowerCase(),
    note: typeof data.note === 'string' && data.note ? data.note : null,
    addedByUid: String(data.addedByUid || ''),
    addedByEmail: String(data.addedByEmail || ''),
    createdAt: toIsoString(data.createdAt),
  });

  if (isBootstrap) {
    const snap = await getDocs(collection(db, path)).catch((err) =>
      handleFirestoreError(err, OperationType.LIST, path)
    );
    for (const d of snap.docs) {
      const entry = mapEntry(d.id, d.data());
      entriesMap.set(entry.email, entry);
    }
  } else {
    const normalizedSelf = (current.email || '').trim().toLowerCase();
    const [addedSnap, selfSnap] = await Promise.all([
      getDocs(query(collection(db, path), where('addedByUid', '==', current.uid))).catch(
        () => null
      ),
      normalizedSelf
        ? getDoc(doc(db, path, normalizedSelf)).catch(() => null)
        : Promise.resolve(null),
    ]);
    if (addedSnap) {
      for (const d of addedSnap.docs) {
        const entry = mapEntry(d.id, d.data());
        entriesMap.set(entry.email, entry);
      }
    }
    if (selfSnap && selfSnap.exists()) {
      const entry = mapEntry(selfSnap.id, selfSnap.data());
      entriesMap.set(entry.email, entry);
    }
  }

  return Array.from(entriesMap.values()).sort((a, b) =>
    a.email.localeCompare(b.email)
  );
}

const ADMIN_EMAIL_REGEX = /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/;

export async function addAdminEmailToFirestore(
  emailInput: string,
  note?: string
): Promise<AdminEmailEntry> {
  const current = auth.currentUser;
  if (!current || !current.emailVerified) {
    throw new Error('Verified administrator sign-in is required.');
  }

  const normalizedEmail = emailInput.trim().toLowerCase();
  if (!ADMIN_EMAIL_REGEX.test(normalizedEmail) || normalizedEmail.length > 254) {
    throw new Error('Enter a valid email address.');
  }

  if ((AUTHORIZED_ADMIN_EMAILS as readonly string[]).includes(normalizedEmail)) {
    throw new Error('This email already has primary administrator access.');
  }

  const cleanNote = note?.trim().slice(0, 120) || null;
  const apiRes = await callAuthenticatedApi<{ entry: AdminEmailEntry }>(
    '/api/admin/manage',
    {
      method: 'POST',
      body: JSON.stringify({
        resource: 'adminEmail',
        email: normalizedEmail,
        note: cleanNote,
      }),
    }
  );
  if (apiRes.ok && apiRes.data?.entry) {
    return apiRes.data.entry;
  }

  const path = `adminEmails/${normalizedEmail}`;
  try {
    const ref = doc(db, 'adminEmails', normalizedEmail);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      throw new Error('This email is already in the authorized admins list.');
    }

    await setDoc(ref, {
      email: normalizedEmail,
      note: cleanNote,
      addedByUid: current.uid,
      addedByEmail: (current.email || '').trim().toLowerCase(),
      createdAt: serverTimestamp(),
    });

    return {
      email: normalizedEmail,
      note: cleanNote,
      addedByUid: current.uid,
      addedByEmail: (current.email || '').trim().toLowerCase(),
      createdAt: new Date().toISOString(),
    };
  } catch (error: any) {
    if (
      error?.message?.includes('already in the authorized') ||
      error?.message?.includes('primary administrator')
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeAdminEmailFromFirestore(email: string): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase();
  if ((AUTHORIZED_ADMIN_EMAILS as readonly string[]).includes(normalizedEmail)) {
    throw new Error('Primary bootstrap administrators cannot be removed.');
  }

  const apiRes = await callAuthenticatedApi('/api/admin/manage', {
    method: 'DELETE',
    body: JSON.stringify({
      resource: 'adminEmail',
      email: normalizedEmail,
    }),
  });
  if (apiRes.ok) return;

  const path = `adminEmails/${normalizedEmail}`;
  try {
    await deleteDoc(doc(db, 'adminEmails', normalizedEmail));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createMovieInFirestore(
  payload: MovieMutationPayload
): Promise<Movie> {
  const clean = validateMoviePayload(payload);

  const apiRes = await callAuthenticatedApi<{ movie: Movie }>('/api/movies', {
    method: 'POST',
    body: JSON.stringify(clean),
  });
  if (apiRes.ok && apiRes.data?.movie) {
    return apiRes.data.movie;
  }

  const uniqueSuffix = `${Date.now().toString(36).slice(-4)}${Math.random()
    .toString(36)
    .slice(2, 5)}`;
  const slug = `${slugifyText(clean.title, 70)}-${uniqueSuffix}`;

  const ref = doc(collection(db, 'movies'));
  const path = `movies/${ref.id}`;

  try {
    await setDoc(ref, {
      ...clean,
      slug,
      uploadedByUid: auth.currentUser?.uid || null,
      viewCount: 0,
      downloadCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const snap = await getDoc(ref);
    return mapDocToMovie(ref.id, snap.data() || clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMovieInFirestore(
  existingMovie: Movie,
  payload: MovieMutationPayload
): Promise<Movie> {
  const clean = validateMoviePayload(payload);

  const apiRes = await callAuthenticatedApi<{ movie: Movie }>('/api/movies', {
    method: 'PATCH',
    body: JSON.stringify({
      movieId: existingMovie.id,
      ...clean,
    }),
  });
  if (apiRes.ok && apiRes.data?.movie) {
    return apiRes.data.movie;
  }

  const path = `movies/${existingMovie.id}`;

  try {
    const ref = doc(db, 'movies', existingMovie.id);
    await updateDoc(ref, {
      ...clean,
      slug: existingMovie.slug || slugifyText(clean.title, 70),
      updatedAt: serverTimestamp(),
    });

    if (
      existingMovie.videoStoragePath &&
      existingMovie.videoStoragePath !== clean.videoStoragePath
    ) {
      await deleteStorageObjectSafe(existingMovie.videoStoragePath);
    }
    if (
      existingMovie.posterStoragePath &&
      existingMovie.posterStoragePath !== clean.posterStoragePath
    ) {
      await deleteStorageObjectSafe(existingMovie.posterStoragePath);
    }
    if (
      existingMovie.trailerStoragePath &&
      existingMovie.trailerStoragePath !== clean.trailerStoragePath
    ) {
      await deleteStorageObjectSafe(existingMovie.trailerStoragePath);
    }
    if (
      existingMovie.subtitleStoragePath &&
      existingMovie.subtitleStoragePath !== clean.subtitleStoragePath
    ) {
      await deleteStorageObjectSafe(existingMovie.subtitleStoragePath);
    }

    const snap = await getDoc(ref);
    return mapDocToMovie(ref.id, snap.data() || clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function quickToggleMovieFieldInFirestore(
  movieId: string,
  field: 'isPublished' | 'isFeatured' | 'isDownloadable',
  nextValue: boolean
): Promise<void> {
  const apiRes = await callAuthenticatedApi('/api/movies', {
    method: 'PATCH',
    body: JSON.stringify({
      movieId,
      toggleField: field,
      nextValue,
    }),
  });
  if (apiRes.ok) return;

  const path = `movies/${movieId}`;
  try {
    await updateDoc(doc(db, 'movies', movieId), {
      [field]: nextValue,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMovieInFirestore(movie: Movie): Promise<void> {
  const apiRes = await callAuthenticatedApi('/api/movies', {
    method: 'DELETE',
    body: JSON.stringify({ movieId: movie.id }),
  });
  if (apiRes.ok) return;

  const path = `movies/${movie.id}`;
  try {
    await deleteDoc(doc(db, 'movies', movie.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  await Promise.all([
    deleteStorageObjectSafe(movie.videoStoragePath),
    deleteStorageObjectSafe(movie.posterStoragePath),
    deleteStorageObjectSafe(movie.trailerStoragePath),
    deleteStorageObjectSafe(movie.subtitleStoragePath),
  ]);
}
