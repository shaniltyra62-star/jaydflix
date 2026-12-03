export const JAYDFLIX_GENRES = [
  'Action',
  'Comedy',
  'Horror',
  'Romance',
  'Adventure',
  'Animation',
  'Drama',
  'Science Fiction',
  'Thriller',
] as const;

export const CINEVA_GENRES = JAYDFLIX_GENRES;

export type CinevaGenre = (typeof JAYDFLIX_GENRES)[number];

export interface CategoryItem {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
}

export interface UserProfile {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  role: 'user' | 'admin';
  emailVerified: boolean;
  authProvider: 'google' | 'email';
}

export interface Movie {
  id: string;
  title: string;
  slug: string;
  description: string;
  releaseYear: number;
  durationMinutes: number;
  genres: string[];
  quality: '720p' | '1080p' | '4K' | string;
  fileSizeBytes: number;
  posterUrl: string | null;
  streamUrl: string;
  trailerUrl: string | null;
  subtitleUrl: string | null;
  subtitleLabel: string;
  videoStoragePath?: string | null;
  posterStoragePath?: string | null;
  trailerStoragePath?: string | null;
  subtitleStoragePath?: string | null;
  uploadedByUid?: string | null;
  isPublished: boolean;
  isFeatured: boolean;
  isDownloadable: boolean;
  viewCount: number;
  downloadCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminEmailEntry {
  email: string;
  note: string | null;
  addedByUid: string;
  addedByEmail: string;
  createdAt: string;
}

export interface WatchProgress {
  progressSeconds: number;
  durationSeconds: number;
  completed: boolean;
}

export interface HistoryMovie extends Movie, WatchProgress {
  lastWatchedAt: string;
}

export interface DownloadRecord {
  downloadId: string;
  quality: string;
  fileSizeBytes: number;
  downloadedAt: string;
  movie: Movie;
}

export interface UserLibrary {
  watchlist: Array<Movie & { addedAt: string }>;
  continueWatching: HistoryMovie[];
  watchHistory: HistoryMovie[];
  downloads: DownloadRecord[];
}

export interface AdminStats {
  totalMovies: number;
  publishedMovies: number;
  totalUsers: number | null;
  totalViews: number;
  totalDownloads: number;
}

export type AppView =
  | 'home'
  | 'movies'
  | 'categories'
  | 'mylist'
  | 'downloads'
  | 'profile'
  | 'movie-detail'
  | 'admin';

export function formatDuration(minutes: number): string {
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins}m`;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return 'Stream';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(idx >= 2 ? 1 : 0)} ${units[idx]}`;
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
