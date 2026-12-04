import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import {
  AUTHORIZED_ADMIN_EMAILS,
  getAdminAuthInstance,
  getAdminFirestoreInstance,
  getAdminStorageInstance,
  getServerFirebaseConfig,
  isAdminSdkReady,
  isBootstrapAdminEmail,
  verifyBearerIdToken,
  verifyCallerIsAdmin,
} from './firebaseAdmin';

export { AUTHORIZED_ADMIN_EMAILS };

export interface PublicCinevaConfig {
  configured: boolean;
  backend: 'firebase';
  projectId: string;
  adminSdkReady: boolean;
  maxVideoUploadBytes: number;
  allowedVideoExtensions: string[];
  allowedVideoMimeTypes: string[];
  vercelEnv: string;
}

export function getPublicRuntimeConfig(): PublicCinevaConfig {
  const cfg = getServerFirebaseConfig();
  const rawMax = Number(
    process.env.VITE_MAX_VIDEO_UPLOAD_BYTES ||
      process.env.MAX_VIDEO_UPLOAD_BYTES ||
      5368709120
  );
  const maxVideoUploadBytes =
    Number.isFinite(rawMax) && rawMax >= 10 * 1024 * 1024
      ? Math.floor(rawMax)
      : 5 * 1024 * 1024 * 1024;

  return {
    configured: Boolean(cfg.projectId && cfg.firestoreDatabaseId),
    backend: 'firebase',
    projectId: cfg.projectId,
    adminSdkReady: cfg.hasServiceAccount,
    maxVideoUploadBytes,
    allowedVideoExtensions: ['.mp4', '.webm', '.mov', '.m4v'],
    allowedVideoMimeTypes: [
      'video/mp4',
      'video/webm',
      'video/quicktime',
      'video/x-m4v',
    ],
    vercelEnv:
      process.env.VERCEL_ENV ||
      (process.env.NODE_ENV === 'production' ? 'production' : 'development'),
  };
}

export function sendJson(
  res: any,
  statusCode: number,
  body: unknown,
  headers: Record<string, string> = {}
): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  for (const [k, v] of Object.entries(headers)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(body));
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1'
  ) {
    return true;
  }

  if (host.includes(':')) {
    if (
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('::ffff:')
    ) {
      return true;
    }
    return false;
  }

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  return false;
}

export function isSafePublicHttpsUrl(rawUrl: string): boolean {
  if (!rawUrl || rawUrl.length > 2000) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateOrBlockedHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

async function parseJsonBody(req: any): Promise<Record<string, any>> {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    return JSON.parse(req.body);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    if (chunks.reduce((sum, c) => sum + c.length, 0) > 65536) {
      throw new Error('Request payload too large.');
    }
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? JSON.parse(raw) : {};
}

function slugifyServer(input: string, maxLen = 70): string {
  const cleaned = String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen);
  return cleaned || 'item';
}

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (val && typeof (val as any).toDate === 'function') {
    return (val as any).toDate().toISOString();
  }
  if (typeof val === 'string' && val) return val;
  return new Date().toISOString();
}

function mapAdminMovieDoc(id: string, data: Record<string, any>) {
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
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

function validateMovieServerInput(input: Record<string, any>) {
  const title = String(input.title || '').trim().slice(0, 160);
  if (title.length < 1) throw new Error('Movie title is required.');

  const description = String(input.description || '').trim().slice(0, 3000);
  if (description.length < 10) {
    throw new Error('Description must be at least 10 characters.');
  }

  const releaseYear = Math.floor(Number(input.releaseYear));
  if (!Number.isFinite(releaseYear) || releaseYear < 1895 || releaseYear > 2035) {
    throw new Error('Enter a valid release year (1895–2035).');
  }

  const durationMinutes = Math.floor(Number(input.durationMinutes));
  if (
    !Number.isFinite(durationMinutes) ||
    durationMinutes < 1 ||
    durationMinutes > 1000
  ) {
    throw new Error('Enter a valid duration in minutes (1–1000).');
  }

  const rawGenres = Array.isArray(input.genres) ? input.genres : [];
  const genres = Array.from(
    new Set(
      rawGenres
        .map((g: unknown) => String(g || '').trim())
        .filter((g: string) => g.length >= 2 && g.length <= 40)
    )
  ).slice(0, 9);
  if (genres.length === 0) throw new Error('Select at least one movie genre.');

  const streamUrl = String(input.streamUrl || '').trim();
  if (!isSafePublicHttpsUrl(streamUrl)) {
    throw new Error('A valid public https:// video stream URL is required.');
  }

  const posterUrl = input.posterUrl ? String(input.posterUrl).trim() : null;
  if (posterUrl && !isSafePublicHttpsUrl(posterUrl)) {
    throw new Error('Poster URL must be a valid public https:// URL.');
  }

  const trailerUrl = input.trailerUrl ? String(input.trailerUrl).trim() : null;
  if (trailerUrl && !isSafePublicHttpsUrl(trailerUrl)) {
    throw new Error('Trailer URL must be a valid public https:// URL.');
  }

  const subtitleUrl = input.subtitleUrl ? String(input.subtitleUrl).trim() : null;
  if (subtitleUrl && !isSafePublicHttpsUrl(subtitleUrl)) {
    throw new Error('Subtitle URL must be a valid public https:// URL.');
  }

  const subtitleLabel =
    String(input.subtitleLabel || 'English').trim().slice(0, 40) || 'English';
  const quality = ['720p', '1080p', '4K'].includes(String(input.quality))
    ? (String(input.quality) as '720p' | '1080p' | '4K')
    : '1080p';
  const fileSizeBytes = Math.max(0, Math.floor(Number(input.fileSizeBytes) || 0));

  const cleanStoragePath = (val: unknown): string | null => {
    if (typeof val !== 'string') return null;
    const trimmed = val.trim().slice(0, 500);
    if (!trimmed) return null;
    if (!trimmed.startsWith('movies/') || trimmed.includes('..')) {
      return null;
    }
    return trimmed;
  };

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
    videoStoragePath: cleanStoragePath(input.videoStoragePath),
    posterStoragePath: cleanStoragePath(input.posterStoragePath),
    trailerStoragePath: cleanStoragePath(input.trailerStoragePath),
    subtitleStoragePath: cleanStoragePath(input.subtitleStoragePath),
    isPublished: Boolean(input.isPublished),
    isFeatured: Boolean(input.isFeatured),
    isDownloadable: Boolean(input.isDownloadable),
  };
}

async function deleteServerStoragePaths(paths: Array<string | null | undefined>) {
  const adminStorage = getAdminStorageInstance();
  if (!adminStorage) return;
  const bucket = adminStorage.bucket();
  await Promise.all(
    paths
      .filter((p): p is string => typeof p === 'string' && p.startsWith('movies/'))
      .map((p) => bucket.file(p).delete({ ignoreNotFound: true }).catch(() => {}))
  );
}

// ============================================================================
// PUBLIC HEALTH & CONFIG
// ============================================================================

export async function handleHealthRequest(_req: any, res: any): Promise<void> {
  const cfg = getServerFirebaseConfig();
  const isVercel = Boolean(process.env.VERCEL);
  sendJson(
    res,
    200,
    {
      ok: true,
      backend: 'firebase',
      configured: Boolean(cfg.projectId && cfg.firestoreDatabaseId),
      adminSdkReady: cfg.hasServiceAccount,
      projectId: cfg.projectId,
      runtime: isVercel ? 'vercel-serverless' : 'node-express',
      region: process.env.VERCEL_REGION || 'europe-west2',
      timestamp: new Date().toISOString(),
    },
    { 'Cache-Control': 'no-store' }
  );
}

export async function handleConfigRequest(_req: any, res: any): Promise<void> {
  const cfg = getPublicRuntimeConfig();
  sendJson(res, 200, cfg, { 'Cache-Control': 'no-store' });
}

// ============================================================================
// SERVER-VERIFIED ADMIN CUSTOM CLAIM SYNC (NO PUBLIC REGISTRATION)
// ============================================================================

export async function handleBootstrapAdminClaimRequest(
  req: any,
  res: any
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const decoded = await verifyBearerIdToken(req);
  if (!decoded) {
    sendJson(res, 401, { error: 'Valid Firebase ID token is required.' });
    return;
  }

  const isAdmin = await verifyCallerIsAdmin(decoded);
  if (!isAdmin) {
    sendJson(res, 403, { error: 'Account is not authorized for administrator access.' });
    return;
  }

  if (!isAdminSdkReady()) {
    sendJson(
      res,
      200,
      {
        ok: true,
        isAdmin: true,
        customClaimsSynced: false,
        adminSdkReady: false,
      },
      { 'Cache-Control': 'no-store' }
    );
    return;
  }

  try {
    const adminAuth = getAdminAuthInstance()!;
    const db = getAdminFirestoreInstance()!;
    const currentClaims = (await adminAuth.getUser(decoded.uid)).customClaims || {};
    if (currentClaims.admin !== true || currentClaims.role !== 'admin') {
      await adminAuth.setCustomUserClaims(decoded.uid, {
        ...currentClaims,
        admin: true,
        role: 'admin',
      });
    }

    await db.collection('admins').doc(decoded.uid).set(
      {
        uid: decoded.uid,
        email: (decoded.email || '').trim().toLowerCase(),
        createdAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    sendJson(
      res,
      200,
      {
        ok: true,
        isAdmin: true,
        customClaimsSynced: true,
        adminSdkReady: true,
      },
      { 'Cache-Control': 'no-store' }
    );
  } catch (err: any) {
    sendJson(res, 500, {
      error: err?.message || 'Unable to synchronize administrator claims.',
    });
  }
}

// ============================================================================
// UPLOAD AUTHORIZATION
// ============================================================================

export async function handleUploadAuthRequest(req: any, res: any): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const decoded = await verifyBearerIdToken(req);
  if (!decoded) {
    sendJson(res, 401, { error: 'Authentication required.' });
    return;
  }

  const isAdmin = await verifyCallerIsAdmin(decoded);
  if (!isAdmin) {
    sendJson(res, 403, { error: 'Only verified administrators can authorize media uploads.' });
    return;
  }

  try {
    const body = await parseJsonBody(req);
    const kind = String(body.kind || '');
    const fileName = String(body.fileName || '').trim();
    const contentType = String(body.contentType || '').toLowerCase();
    const fileSizeBytes = Number(body.fileSizeBytes || 0);

    const folderMap: Record<string, string> = {
      video: 'movies/videos',
      trailer: 'movies/trailers',
      poster: 'movies/posters',
      subtitle: 'movies/subtitles',
    };

    if (!folderMap[kind] || !fileName) {
      sendJson(res, 400, { error: 'Valid asset kind and fileName are required.' });
      return;
    }

    const maxVideoBytes = getPublicRuntimeConfig().maxVideoUploadBytes;
    const sizeCap =
      kind === 'poster'
        ? 15 * 1024 * 1024
        : kind === 'subtitle'
        ? 5 * 1024 * 1024
        : maxVideoBytes;

    if (!Number.isFinite(fileSizeBytes) || fileSizeBytes <= 0 || fileSizeBytes > sizeCap) {
      sendJson(res, 400, { error: 'File size is empty or exceeds configured limit.' });
      return;
    }

    if ((kind === 'video' || kind === 'trailer') && contentType && !contentType.startsWith('video/')) {
      sendJson(res, 400, { error: 'Invalid video MIME type.' });
      return;
    }
    if (kind === 'poster' && contentType && !contentType.startsWith('image/')) {
      sendJson(res, 400, { error: 'Invalid poster image MIME type.' });
      return;
    }

    const parts = fileName.split('.');
    const ext =
      parts.length > 1 ? `.${parts.pop()!.toLowerCase().replace(/[^a-z0-9]/g, '')}` : '';
    const base = slugifyServer(parts.join('-'), 60);
    const storagePath = `${folderMap[kind]}/${base}-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 7)}${ext}`;

    const cfg = getServerFirebaseConfig();
    sendJson(
      res,
      200,
      {
        ok: true,
        authorized: true,
        storagePath,
        bucket: cfg.storageBucket,
        maxBytes: sizeCap,
        adminSdkReady: cfg.hasServiceAccount,
      },
      { 'Cache-Control': 'no-store' }
    );
  } catch (err: any) {
    sendJson(res, 400, { error: err?.message || 'Invalid upload authorization request.' });
  }
}

// ============================================================================
// PROTECTED STREAM & DOWNLOAD AUTHORIZATION
// ============================================================================

export async function handleStreamRequest(req: any, res: any): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  try {
    let movieId = '';
    let streamUrl = '';
    let action: 'stream' | 'download' = 'stream';

    if (req.method === 'GET') {
      const url = new URL(req.url || '/', 'https://jaydflix.local');
      movieId = String(url.searchParams.get('movieId') || req.query?.movieId || '').trim();
      streamUrl = String(url.searchParams.get('streamUrl') || req.query?.streamUrl || '').trim();
      action =
        (url.searchParams.get('action') || req.query?.action) === 'download'
          ? 'download'
          : 'stream';
    } else {
      const body = await parseJsonBody(req);
      movieId = String(body.movieId || '').trim();
      streamUrl = String(body.streamUrl || '').trim();
      action = body.action === 'download' ? 'download' : 'stream';
    }

    if (!movieId || !/^[a-zA-Z0-9_-]{1,128}$/.test(movieId)) {
      sendJson(res, 400, { error: 'A valid movieId is required.' });
      return;
    }

    const decoded = await verifyBearerIdToken(req);
    if (action === 'download' && !decoded) {
      sendJson(res, 401, { error: 'Authentication required for authorized downloads.' });
      return;
    }

    if (streamUrl && !isSafePublicHttpsUrl(streamUrl)) {
      sendJson(res, 400, { error: 'Movie media URL is not a valid public HTTPS resource.' });
      return;
    }

    let resolvedUrl = streamUrl || null;
    let downloadable = true;
    let signedUrlIssued = false;

    const db = getAdminFirestoreInstance();
    if (db) {
      const snap = await db.collection('movies').doc(movieId).get();
      if (!snap.exists) {
        sendJson(res, 404, { error: 'Movie not found.' });
        return;
      }
      const data = snap.data() || {};
      const callerIsAdmin = decoded ? await verifyCallerIsAdmin(decoded) : false;

      if (!data.isPublished && !callerIsAdmin) {
        sendJson(res, 403, { error: 'This title is not currently published.' });
        return;
      }

      downloadable = Boolean(data.isDownloadable);
      if (action === 'download' && !downloadable) {
        sendJson(res, 403, { error: 'Authorized downloads are disabled for this title.' });
        return;
      }

      if (typeof data.streamUrl === 'string' && data.streamUrl) {
        resolvedUrl = data.streamUrl;
      }

      const videoStoragePath =
        typeof data.videoStoragePath === 'string' ? data.videoStoragePath : null;
      const adminStorage = getAdminStorageInstance();
      if (adminStorage && videoStoragePath && videoStoragePath.startsWith('movies/')) {
        try {
          const [signedUrl] = await adminStorage
            .bucket()
            .file(videoStoragePath)
            .getSignedUrl({
              version: 'v4',
              action: 'read',
              expires: Date.now() + 2 * 60 * 60 * 1000,
              ...(action === 'download'
                ? {
                    responseDisposition: `attachment; filename="${slugifyServer(
                      data.title || 'jaydflix-film',
                      60
                    )}.mp4"`,
                  }
                : {}),
            });
          resolvedUrl = signedUrl;
          signedUrlIssued = true;
        } catch {
          // Retain stored download/CDN streamUrl if Storage bucket signing is unavailable
        }
      }
    }

    sendJson(
      res,
      200,
      {
        ok: true,
        movieId,
        streamUrl: resolvedUrl,
        downloadable,
        signedUrlIssued,
      },
      { 'Cache-Control': 'no-store' }
    );
  } catch (err: any) {
    sendJson(res, 400, { error: err?.message || 'Unable to validate stream request.' });
  }
}

// ============================================================================
// PROTECTED ADMIN MOVIE CRUD & DASHBOARD STATS (/api/movies)
// ============================================================================

export async function handleMoviesApiRequest(req: any, res: any): Promise<void> {
  const decoded = await verifyBearerIdToken(req);
  if (!decoded) {
    sendJson(res, 401, { error: 'Valid Firebase ID token is required.' });
    return;
  }

  const isAdmin = await verifyCallerIsAdmin(decoded);
  if (!isAdmin) {
    sendJson(res, 403, { error: 'Administrator privileges required.' });
    return;
  }

  const db = getAdminFirestoreInstance();
  if (!db) {
    sendJson(res, 503, {
      code: 'ADMIN_SDK_UNCONFIGURED',
      error:
        'Firebase Admin service-account credentials are not configured on this server yet.',
    });
    return;
  }

  try {
    if (req.method === 'GET') {
      const [moviesSnap, categoriesSnap, usersSnap, adminEmailsSnap] = await Promise.all([
        db.collection('movies').get(),
        db.collection('categories').where('sortOrder', '>=', 0).get(),
        db.collection('users').get(),
        db.collection('adminEmails').get(),
      ]);

      const movies = moviesSnap.docs
        .map((d) => mapAdminMovieDoc(d.id, d.data()))
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );

      const categories = categoriesSnap.docs
        .map((d) => ({
          id: d.id,
          name: String(d.data().name || ''),
          slug: String(d.data().slug || d.id),
          sortOrder: Number(d.data().sortOrder || 0),
        }))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

      const adminEmails = adminEmailsSnap.docs
        .map((d) => ({
          email: String(d.data().email || d.id).toLowerCase(),
          note: typeof d.data().note === 'string' && d.data().note ? d.data().note : null,
          addedByUid: String(d.data().addedByUid || ''),
          addedByEmail: String(d.data().addedByEmail || ''),
          createdAt: toIso(d.data().createdAt),
        }))
        .sort((a, b) => a.email.localeCompare(b.email));

      const stats = {
        totalMovies: movies.length,
        publishedMovies: movies.filter((m) => m.isPublished).length,
        totalUsers: usersSnap.size,
        totalViews: movies.reduce((sum, m) => sum + m.viewCount, 0),
        totalDownloads: movies.reduce((sum, m) => sum + m.downloadCount, 0),
      };

      sendJson(res, 200, { ok: true, stats, movies, categories, adminEmails }, { 'Cache-Control': 'no-store' });
      return;
    }

    if (req.method === 'POST') {
      const body = await parseJsonBody(req);
      const clean = validateMovieServerInput(body);
      const uniqueSuffix = `${Date.now().toString(36).slice(-4)}${Math.random()
        .toString(36)
        .slice(2, 5)}`;
      const slug = `${slugifyServer(clean.title, 70)}-${uniqueSuffix}`;

      const ref = db.collection('movies').doc();
      await ref.set({
        ...clean,
        slug,
        uploadedByUid: decoded.uid,
        viewCount: 0,
        downloadCount: 0,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      const createdSnap = await ref.get();
      sendJson(
        res,
        201,
        { ok: true, movie: mapAdminMovieDoc(ref.id, createdSnap.data() || clean) },
        { 'Cache-Control': 'no-store' }
      );
      return;
    }

    if (req.method === 'PATCH') {
      const body = await parseJsonBody(req);
      const movieId = String(body.movieId || '').trim();
      if (!movieId || !/^[a-zA-Z0-9_-]{1,128}$/.test(movieId)) {
        sendJson(res, 400, { error: 'Valid movieId is required.' });
        return;
      }

      const ref = db.collection('movies').doc(movieId);
      const existingSnap = await ref.get();
      if (!existingSnap.exists) {
        sendJson(res, 404, { error: 'Movie not found.' });
        return;
      }
      const existingData = existingSnap.data() || {};

      // Quick toggle mode for publish/feature/downloadable switches
      if (
        body.toggleField &&
        ['isPublished', 'isFeatured', 'isDownloadable'].includes(String(body.toggleField))
      ) {
        const field = String(body.toggleField);
        await ref.update({
          [field]: Boolean(body.nextValue),
          updatedAt: FieldValue.serverTimestamp(),
        });
        const updatedSnap = await ref.get();
        sendJson(
          res,
          200,
          { ok: true, movie: mapAdminMovieDoc(ref.id, updatedSnap.data() || {}) },
          { 'Cache-Control': 'no-store' }
        );
        return;
      }

      const clean = validateMovieServerInput(body);
      await ref.update({
        ...clean,
        slug: existingData.slug || slugifyServer(clean.title, 70),
        updatedAt: FieldValue.serverTimestamp(),
      });

      const stalePaths: Array<string | null> = [];
      if (existingData.videoStoragePath && existingData.videoStoragePath !== clean.videoStoragePath) {
        stalePaths.push(existingData.videoStoragePath);
      }
      if (existingData.posterStoragePath && existingData.posterStoragePath !== clean.posterStoragePath) {
        stalePaths.push(existingData.posterStoragePath);
      }
      if (existingData.trailerStoragePath && existingData.trailerStoragePath !== clean.trailerStoragePath) {
        stalePaths.push(existingData.trailerStoragePath);
      }
      if (existingData.subtitleStoragePath && existingData.subtitleStoragePath !== clean.subtitleStoragePath) {
        stalePaths.push(existingData.subtitleStoragePath);
      }
      if (stalePaths.length > 0) {
        await deleteServerStoragePaths(stalePaths);
      }

      const updatedSnap = await ref.get();
      sendJson(
        res,
        200,
        { ok: true, movie: mapAdminMovieDoc(ref.id, updatedSnap.data() || clean) },
        { 'Cache-Control': 'no-store' }
      );
      return;
    }

    if (req.method === 'DELETE') {
      const url = new URL(req.url || '/', 'https://jaydflix.local');
      let movieId = String(url.searchParams.get('movieId') || req.query?.movieId || '').trim();
      if (!movieId) {
        const body: Record<string, any> = await parseJsonBody(req).catch(
          () => ({} as Record<string, any>)
        );
        movieId = String(body.movieId || '').trim();
      }
      if (!movieId || !/^[a-zA-Z0-9_-]{1,128}$/.test(movieId)) {
        sendJson(res, 400, { error: 'Valid movieId is required.' });
        return;
      }

      const ref = db.collection('movies').doc(movieId);
      const snap = await ref.get();
      if (!snap.exists) {
        sendJson(res, 404, { error: 'Movie not found.' });
        return;
      }
      const data = snap.data() || {};
      await ref.delete();
      await deleteServerStoragePaths([
        data.videoStoragePath,
        data.posterStoragePath,
        data.trailerStoragePath,
        data.subtitleStoragePath,
      ]);

      sendJson(res, 200, { ok: true, deletedId: movieId }, { 'Cache-Control': 'no-store' });
      return;
    }

    sendJson(res, 405, { error: 'Method not allowed.' });
  } catch (err: any) {
    sendJson(res, 400, { error: err?.message || 'Movie operation failed.' });
  }
}

// ============================================================================
// PROTECTED ADMIN CATEGORY & ALLOWLIST MANAGEMENT (/api/admin/manage)
// ============================================================================

const ADMIN_EMAIL_REGEX = /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/;

export async function handleAdminManageRequest(req: any, res: any): Promise<void> {
  if (req.method !== 'POST' && req.method !== 'DELETE') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const decoded = await verifyBearerIdToken(req);
  if (!decoded) {
    sendJson(res, 401, { error: 'Valid Firebase ID token is required.' });
    return;
  }

  const isAdmin = await verifyCallerIsAdmin(decoded);
  if (!isAdmin) {
    sendJson(res, 403, { error: 'Administrator privileges required.' });
    return;
  }

  const db = getAdminFirestoreInstance();
  if (!db) {
    sendJson(res, 503, {
      code: 'ADMIN_SDK_UNCONFIGURED',
      error: 'Firebase Admin service-account credentials are not configured on this server yet.',
    });
    return;
  }

  try {
    const body = await parseJsonBody(req);
    const resource = String(body.resource || '');

    if (resource === 'category') {
      if (req.method === 'DELETE') {
        const categoryId = String(body.categoryId || '').trim();
        if (!categoryId || !/^[a-zA-Z0-9_-]{1,128}$/.test(categoryId)) {
          sendJson(res, 400, { error: 'Valid categoryId is required.' });
          return;
        }
        await db.collection('categories').doc(categoryId).delete();
        sendJson(res, 200, { ok: true }, { 'Cache-Control': 'no-store' });
        return;
      }

      const cleanName = String(body.name || '').trim().slice(0, 40);
      if (cleanName.length < 2) {
        sendJson(res, 400, { error: 'Category name must be at least 2 characters.' });
        return;
      }
      const slug = slugifyServer(cleanName, 40);
      const sortOrder = Math.max(0, Math.min(1000, Math.floor(Number(body.sortOrder) || 0)));
      const docId = body.existingId ? String(body.existingId).trim() : slug;
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(docId)) {
        sendJson(res, 400, { error: 'Invalid category identifier.' });
        return;
      }

      const ref = db.collection('categories').doc(docId);
      const existing = await ref.get();
      if (existing.exists) {
        await ref.update({
          name: cleanName,
          slug,
          sortOrder,
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        await ref.set({
          name: cleanName,
          slug,
          sortOrder,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      sendJson(res, 200, { ok: true, id: docId }, { 'Cache-Control': 'no-store' });
      return;
    }

    if (resource === 'adminEmail') {
      const normalizedEmail = String(body.email || '').trim().toLowerCase();
      if (!ADMIN_EMAIL_REGEX.test(normalizedEmail) || normalizedEmail.length > 254) {
        sendJson(res, 400, { error: 'Enter a valid email address.' });
        return;
      }

      if (req.method === 'DELETE') {
        if (isBootstrapAdminEmail(normalizedEmail)) {
          sendJson(res, 400, { error: 'Primary bootstrap administrators cannot be removed.' });
          return;
        }
        await db.collection('adminEmails').doc(normalizedEmail).delete();
        sendJson(res, 200, { ok: true }, { 'Cache-Control': 'no-store' });
        return;
      }

      if (isBootstrapAdminEmail(normalizedEmail)) {
        sendJson(res, 400, { error: 'This email already has primary administrator access.' });
        return;
      }

      const ref = db.collection('adminEmails').doc(normalizedEmail);
      const existing = await ref.get();
      if (existing.exists) {
        sendJson(res, 409, { error: 'This email is already in the authorized admins list.' });
        return;
      }

      const cleanNote = body.note ? String(body.note).trim().slice(0, 120) : null;
      const entry = {
        email: normalizedEmail,
        note: cleanNote,
        addedByUid: decoded.uid,
        addedByEmail: (decoded.email || '').trim().toLowerCase(),
        createdAt: FieldValue.serverTimestamp(),
      };
      await ref.set(entry);

      sendJson(
        res,
        201,
        {
          ok: true,
          entry: {
            email: normalizedEmail,
            note: cleanNote,
            addedByUid: decoded.uid,
            addedByEmail: (decoded.email || '').trim().toLowerCase(),
            createdAt: new Date().toISOString(),
          },
        },
        { 'Cache-Control': 'no-store' }
      );
      return;
    }

    sendJson(res, 400, { error: 'Unsupported management resource.' });
  } catch (err: any) {
    sendJson(res, 400, { error: err?.message || 'Admin management action failed.' });
  }
}

// ============================================================================
// VIEWING & DOWNLOAD STATISTICS (/api/stats)
// ============================================================================

export async function handleStatsRequest(req: any, res: any): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const decoded = await verifyBearerIdToken(req);
  if (!decoded) {
    sendJson(res, 401, { error: 'Authentication required to record viewing statistics.' });
    return;
  }

  const db = getAdminFirestoreInstance();
  if (!db) {
    sendJson(res, 503, {
      code: 'ADMIN_SDK_UNCONFIGURED',
      error: 'Firebase Admin service-account credentials are not configured on this server yet.',
    });
    return;
  }

  try {
    const body = await parseJsonBody(req);
    const type = String(body.type || '');
    const movieId = String(body.movieId || '').trim();
    if (!movieId || !/^[a-zA-Z0-9_-]{1,128}$/.test(movieId)) {
      sendJson(res, 400, { error: 'Valid movieId is required.' });
      return;
    }

    const movieRef = db.collection('movies').doc(movieId);
    const movieSnap = await movieRef.get();
    if (!movieSnap.exists) {
      sendJson(res, 404, { error: 'Movie not found.' });
      return;
    }
    const movieData = movieSnap.data() || {};
    if (!movieData.isPublished) {
      sendJson(res, 403, { error: 'Cannot record stats for unpublished movies.' });
      return;
    }

    if (type === 'view') {
      await movieRef.update({
        viewCount: FieldValue.increment(1),
        updatedAt: FieldValue.serverTimestamp(),
      });
      sendJson(res, 200, { ok: true }, { 'Cache-Control': 'no-store' });
      return;
    }

    if (type === 'progress') {
      const durationSeconds = Math.max(
        0,
        Math.min(86400, Math.floor(Number(body.durationSeconds) || 0))
      );
      const progressSeconds = Math.max(
        0,
        Math.min(86400, Math.floor(Number(body.progressSeconds) || 0))
      );
      const completed =
        durationSeconds > 0 && progressSeconds / durationSeconds >= 0.92;

      const histRef = db
        .collection('users')
        .doc(decoded.uid)
        .collection('watchHistory')
        .doc(movieId);

      const histSnap = await histRef.get();
      if (histSnap.exists) {
        await histRef.update({
          progressSeconds,
          durationSeconds,
          completed,
          lastWatchedAt: FieldValue.serverTimestamp(),
        });
      } else {
        await histRef.set({
          userId: decoded.uid,
          movieId,
          progressSeconds,
          durationSeconds,
          completed,
          createdAt: FieldValue.serverTimestamp(),
          lastWatchedAt: FieldValue.serverTimestamp(),
        });
      }
      sendJson(res, 200, { ok: true }, { 'Cache-Control': 'no-store' });
      return;
    }

    if (type === 'download') {
      if (!movieData.isDownloadable) {
        sendJson(res, 403, { error: 'Downloads are disabled for this movie.' });
        return;
      }

      const quality = ['720p', '1080p', '4K'].includes(String(movieData.quality))
        ? String(movieData.quality)
        : '1080p';
      const fileSizeBytes = Math.max(0, Math.floor(Number(movieData.fileSizeBytes) || 0));

      const downloadRef = db
        .collection('users')
        .doc(decoded.uid)
        .collection('downloads')
        .doc();

      const batch = db.batch();
      batch.set(downloadRef, {
        userId: decoded.uid,
        movieId,
        movieTitle: String(movieData.title || 'Movie').trim().slice(0, 160),
        quality,
        fileSizeBytes,
        downloadedAt: FieldValue.serverTimestamp(),
      });
      batch.update(movieRef, {
        downloadCount: FieldValue.increment(1),
        updatedAt: FieldValue.serverTimestamp(),
      });
      await batch.commit();

      sendJson(res, 200, { ok: true, downloadId: downloadRef.id }, { 'Cache-Control': 'no-store' });
      return;
    }

    sendJson(res, 400, { error: 'Unsupported stats event type.' });
  } catch (err: any) {
    sendJson(res, 400, { error: err?.message || 'Unable to record statistics.' });
  }
}

export async function handleAuthCallbackRequest(_req: any, res: any): Promise<void> {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end('<!doctype html><html><body><script>window.location.replace("/");</script></body></html>');
}
