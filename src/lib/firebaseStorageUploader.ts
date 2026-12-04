import {
  deleteObject,
  getDownloadURL,
  list,
  ref,
  uploadBytesResumable,
  type UploadTask,
} from 'firebase/storage';
import { auth, getConfiguredMaxVideoBytes, storage } from './firebase';

export type MediaAssetKind = 'video' | 'trailer' | 'poster' | 'subtitle';

export interface MediaUploadProgress {
  status: 'idle' | 'uploading' | 'paused' | 'completed' | 'error' | 'cancelled';
  uploadedBytes: number;
  totalBytes: number;
  percentage: number;
  speedBytesPerSec: number;
  etaSeconds: number;
  errorMessage?: string;
}

export interface StorageDiagnosticStatus {
  state: 'ready' | 'warning' | 'unavailable';
  code: 'ok' | 'unauthorized' | 'not-initialized' | 'cors-or-network';
  bucket: string;
  message: string;
}

const FOLDER_MAP: Record<MediaAssetKind, string> = {
  video: 'movies/videos',
  trailer: 'movies/trailers',
  poster: 'movies/posters',
  subtitle: 'movies/subtitles',
};

const VIDEO_EXTENSIONS = ['.mp4', '.webm', '.mov', '.m4v'];
const VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-m4v',
];

const POSTER_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const POSTER_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

const DEFAULT_MAX_VIDEO_BYTES = 5 * 1024 * 1024 * 1024;
const MAX_POSTER_BYTES = 15 * 1024 * 1024;
const MAX_SUBTITLE_BYTES = 5 * 1024 * 1024;

export function getMaxVideoUploadBytes(): number {
  return getConfiguredMaxVideoBytes() || DEFAULT_MAX_VIDEO_BYTES;
}

export function validateMediaFile(
  file: File,
  kind: MediaAssetKind
): { valid: boolean; error?: string } {
  const name = file.name.toLowerCase();
  const type = (file.type || '').toLowerCase();

  if (file.size <= 0) {
    return { valid: false, error: 'Selected file is empty.' };
  }

  if (kind === 'video' || kind === 'trailer') {
    const extValid = VIDEO_EXTENSIONS.some((ext) => name.endsWith(ext));
    const mimeValid = type === '' || VIDEO_MIME_TYPES.includes(type);
    if (!extValid || !mimeValid) {
      return {
        valid: false,
        error: 'Unsupported video format. Allowed: MP4, WebM, MOV, M4V.',
      };
    }
    const maxBytes = getMaxVideoUploadBytes();
    if (file.size > maxBytes) {
      const limitGb = (maxBytes / (1024 * 1024 * 1024)).toFixed(2);
      return {
        valid: false,
        error: `Video exceeds maximum upload limit of ${limitGb} GB.`,
      };
    }
    return { valid: true };
  }

  if (kind === 'poster') {
    const extValid = POSTER_EXTENSIONS.some((ext) => name.endsWith(ext));
    const mimeValid = type === '' || POSTER_MIME_TYPES.includes(type);
    if (!extValid || !mimeValid) {
      return {
        valid: false,
        error: 'Unsupported image format. Allowed: JPG, PNG, WebP.',
      };
    }
    if (file.size > MAX_POSTER_BYTES) {
      return { valid: false, error: 'Poster image exceeds 15 MB limit.' };
    }
    return { valid: true };
  }

  if (!name.endsWith('.vtt') && type !== 'text/vtt') {
    return { valid: false, error: 'Subtitle track must be a .vtt (WebVTT) file.' };
  }
  if (file.size > MAX_SUBTITLE_BYTES) {
    return { valid: false, error: 'Subtitle file exceeds 5 MB limit.' };
  }
  return { valid: true };
}

function sanitizeFilename(name: string): string {
  const parts = name.trim().split('.');
  const ext =
    parts.length > 1 ? `.${parts.pop()!.toLowerCase().replace(/[^a-z0-9]/g, '')}` : '';
  const base = parts
    .join('-')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${base || 'media'}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}${ext}`;
}

function resolveMimeType(file: File, kind: MediaAssetKind): string {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (kind === 'subtitle' || lower.endsWith('.vtt')) return 'text/vtt';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'video/mp4';
}

function formatStorageUploadError(err: any): string {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();

  if (code.includes('storage/unauthorized') || msg.includes('permission')) {
    return 'Firebase Storage rejected this upload (storage/unauthorized). Ensure Storage Rules allow verified admin writes under /movies/{allPaths=**}, or link an external https:// video URL.';
  }
  if (
    code.includes('storage/bucket-not-found') ||
    code.includes('storage/project-not-found') ||
    msg.includes('404')
  ) {
    return 'Firebase Storage bucket is not active yet. Open Firebase Console → Storage → Get Started (Blaze billing plan may be required for Storage buckets on newer Firebase projects), or publish using an external https:// link.';
  }
  if (code.includes('storage/quota-exceeded')) {
    return 'Firebase Storage quota reached for the current billing plan. Upgrade the Firebase Storage quota or publish using an external https:// video link.';
  }
  if (code.includes('storage/retry-limit-exceeded') || msg.includes('network')) {
    return 'Network interrupted during upload. Check your connection and click Retry, or link an external https:// URL.';
  }
  if (code.includes('storage/unknown') || msg.includes('cors')) {
    return 'Upload blocked by Storage CORS or bucket configuration. Configure Storage CORS for your domain or publish using an external https:// video URL.';
  }
  return (
    err?.message ||
    'Upload failed. Check Firebase Storage permissions/CORS or publish using an authorized https:// URL.'
  );
}

export async function checkFirebaseStorageStatus(): Promise<StorageDiagnosticStatus> {
  const bucket = storage.app.options.storageBucket || 'default-bucket';
  try {
    const probe = list(ref(storage, 'movies'), { maxResults: 1 });
    const timeout = new Promise<never>((_resolve, reject) =>
      window.setTimeout(() => reject(new Error('STORAGE_PROBE_TIMEOUT')), 5000)
    );
    await Promise.race([probe, timeout]);
    return {
      state: 'ready',
      code: 'ok',
      bucket,
      message:
        'Firebase Cloud Storage is connected and ready for direct video/poster uploads, or you can publish using any external https:// media link.',
    };
  } catch (err: any) {
    const code = String(err?.code || '').toLowerCase();
    const msg = String(err?.message || '').toLowerCase();

    if (code.includes('storage/unauthorized')) {
      return {
        state: 'warning',
        code: 'unauthorized',
        bucket,
        message:
          'Firebase Storage bucket exists, but Storage Rules denied read/write access. Deploy storage.rules to allow verified admins, or link external https:// URLs.',
      };
    }
    if (
      code.includes('storage/bucket-not-found') ||
      code.includes('storage/project-not-found') ||
      msg.includes('404')
    ) {
      return {
        state: 'unavailable',
        code: 'not-initialized',
        bucket,
        message:
          'Firebase Storage is not initialized yet in Firebase Console. Note: enabling a Firebase Storage bucket may require the Blaze pay-as-you-go plan. You can still publish movies immediately using external https:// URLs.',
      };
    }
    return {
      state: 'warning',
      code: 'cors-or-network',
      bucket,
      message:
        'Unable to verify Firebase Storage from this browser origin (CORS, Blaze bucket activation, or network setup pending). Configure Storage CORS or publish anytime via external https:// URLs.',
    };
  }
}

export async function deleteStorageObjectSafe(
  storagePath: string | null | undefined
): Promise<void> {
  if (!storagePath) return;
  try {
    const targetRef = ref(storage, storagePath.trim());
    await deleteObject(targetRef);
  } catch {
    // Best-effort cleanup
  }
}

export class ResumableFirebaseUploader {
  private readonly file: File;
  private readonly kind: MediaAssetKind;
  private storagePath: string;
  private readonly onProgress: (progress: MediaUploadProgress) => void;
  private task: UploadTask | null = null;
  private cancelled = false;
  private paused = false;
  private lastSampleMs = 0;
  private lastSampleBytes = 0;
  private smoothedSpeed = 0;
  private latestUploaded = 0;
  private completedResult: { downloadUrl: string; storagePath: string } | null = null;

  constructor(
    file: File,
    kind: MediaAssetKind,
    onProgress: (progress: MediaUploadProgress) => void
  ) {
    this.file = file;
    this.kind = kind;
    this.storagePath = `${FOLDER_MAP[kind]}/${sanitizeFilename(file.name)}`;
    this.onProgress = onProgress;
  }

  private emit(
    status: MediaUploadProgress['status'],
    uploadedBytes: number,
    errorMessage?: string
  ) {
    const totalBytes = this.file.size;
    const percentage =
      totalBytes > 0 ? Math.min(100, Math.round((uploadedBytes / totalBytes) * 100)) : 0;
    const etaSeconds =
      this.smoothedSpeed > 0 && uploadedBytes < totalBytes
        ? Math.ceil((totalBytes - uploadedBytes) / this.smoothedSpeed)
        : 0;

    this.onProgress({
      status,
      uploadedBytes,
      totalBytes,
      percentage,
      speedBytesPerSec: this.smoothedSpeed,
      etaSeconds,
      errorMessage,
    });
  }

  public async startOrResume(): Promise<{ downloadUrl: string; storagePath: string }> {
    if (this.completedResult) {
      return this.completedResult;
    }

    if (auth.currentUser) {
      await auth.currentUser.reload().catch(() => {});
    }

    const idToken = auth.currentUser
      ? await auth.currentUser.getIdToken(true).catch(() => '')
      : '';

    if (!auth.currentUser || !auth.currentUser.emailVerified || !idToken) {
      const msg =
        'Sign in with a verified administrator account before uploading media files.';
      this.emit('error', this.latestUploaded, msg);
      throw new Error(msg);
    }

    // Request server-verified upload authorization & scoped Storage destination path
    const contentType = resolveMimeType(this.file, this.kind);
    try {
      const authRes = await fetch('/api/upload-auth', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          kind: this.kind,
          fileName: this.file.name,
          contentType,
          fileSizeBytes: this.file.size,
        }),
      });
      if (authRes.ok) {
        const authData = await authRes.json();
        if (typeof authData?.storagePath === 'string' && authData.storagePath.startsWith('movies/')) {
          this.storagePath = authData.storagePath;
        }
      } else if (authRes.status === 401 || authRes.status === 403 || authRes.status === 400) {
        const errBody = await authRes.json().catch(() => null);
        const msg = errBody?.error || 'Server denied upload authorization.';
        this.emit('error', this.latestUploaded, msg);
        throw new Error(msg);
      }
    } catch (authErr: any) {
      if (authErr?.message && !authErr.message.includes('fetch')) {
        throw authErr;
      }
    }

    this.cancelled = false;
    this.paused = false;

    const now = Date.now();
    this.lastSampleMs = now;
    this.lastSampleBytes = this.latestUploaded;
    this.emit('uploading', this.latestUploaded);

    return new Promise((resolve, reject) => {
      if (this.task) {
        const resumed = this.task.resume();
        if (resumed) {
          return;
        }
        this.task = null;
      }

      const storageRef = ref(storage, this.storagePath);

      this.task = uploadBytesResumable(storageRef, this.file, {
        contentType,
        cacheControl: 'public, max-age=3600',
      });

      this.task.on(
        'state_changed',
        (snapshot) => {
          if (this.cancelled || this.paused) return;
          const bytesUploaded = snapshot.bytesTransferred;
          const bytesTotal = snapshot.totalBytes;
          this.latestUploaded = bytesUploaded;

          const sampleNow = Date.now();
          const dtSec = Math.max(0.25, (sampleNow - this.lastSampleMs) / 1000);
          if (dtSec >= 0.35 || bytesUploaded === bytesTotal) {
            const deltaBytes = Math.max(0, bytesUploaded - this.lastSampleBytes);
            const instantSpeed = deltaBytes / dtSec;
            this.smoothedSpeed =
              this.smoothedSpeed > 0
                ? this.smoothedSpeed * 0.65 + instantSpeed * 0.35
                : instantSpeed;
            this.lastSampleMs = sampleNow;
            this.lastSampleBytes = bytesUploaded;
          }
          this.emit('uploading', bytesUploaded);
        },
        (err) => {
          this.task = null;
          if (this.cancelled) {
            reject(new Error('UPLOAD_CANCELLED_BY_USER'));
            return;
          }
          if (this.paused) {
            return;
          }
          const friendly = formatStorageUploadError(err);
          this.emit('error', this.latestUploaded, friendly);
          reject(new Error(friendly));
        },
        async () => {
          try {
            const downloadUrl = await getDownloadURL(this.task!.snapshot.ref);
            const result = {
              downloadUrl,
              storagePath: this.storagePath,
            };
            this.completedResult = result;
            this.latestUploaded = this.file.size;
            this.emit('completed', this.file.size);
            resolve(result);
          } catch (err: any) {
            this.task = null;
            const msg = err?.message || 'Unable to resolve uploaded file URL.';
            this.emit('error', this.latestUploaded, msg);
            reject(new Error(msg));
          }
        }
      );
    });
  }

  public pause(): void {
    if (!this.task) return;
    this.paused = true;
    this.task.pause();
    this.emit('paused', this.latestUploaded);
  }

  public cancel(): void {
    this.cancelled = true;
    this.paused = false;
    if (this.task) {
      this.task.cancel();
      this.task = null;
    }
    this.emit('cancelled', 0);
  }
}

export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 KB/s';
  const mb = bytesPerSec / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB/s`;
  return `${Math.round(bytesPerSec / 1024)} KB/s`;
}

export function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '--';
  if (seconds < 60) return `${Math.ceil(seconds)}s left`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.ceil(seconds % 60);
  return `${mins}m ${secs}s left`;
}
