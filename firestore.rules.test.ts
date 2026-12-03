/**
 * Phase 0 TDD Specification for JaydFlix Firestore Security Rules.
 * Verifies that all 12 adversarial "Dirty Dozen" payloads are rejected with PERMISSION_DENIED.
 */

export interface AdversarialTestCase {
  id: number;
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  actor: {
    uid: string | null;
    email?: string;
    emailVerified?: boolean;
  };
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: AdversarialTestCase[] = [
  {
    id: 1,
    name: 'Self-privilege escalation on user profile creation',
    collectionPath: 'users/user_attacker',
    operation: 'create',
    actor: { uid: 'user_attacker', email: 'attacker@example.com', emailVerified: true },
    payload: {
      uid: 'user_attacker',
      displayName: 'Attacker',
      role: 'admin',
      authProvider: 'google',
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified email spoofing admin access',
    collectionPath: 'movies/spoof_movie_1',
    operation: 'create',
    actor: { uid: 'spoof_uid', email: 'shaniltyra62@gmail.com', emailVerified: false },
    payload: { title: 'Spoofed Film' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-user PII read on private info subcollection',
    collectionPath: 'users/user_victim/private/info',
    operation: 'get',
    actor: { uid: 'user_attacker', email: 'attacker@example.com', emailVerified: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow ghost field injection on user profile',
    collectionPath: 'users/user_attacker',
    operation: 'create',
    actor: { uid: 'user_attacker', email: 'attacker@example.com', emailVerified: true },
    payload: {
      uid: 'user_attacker',
      displayName: 'Attacker',
      role: 'user',
      authProvider: 'google',
      isVerified: true,
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Client-side forged timestamp on watchlist creation',
    collectionPath: 'users/user_attacker/watchlist/movie_1',
    operation: 'create',
    actor: { uid: 'user_attacker', email: 'attacker@example.com', emailVerified: true },
    payload: {
      userId: 'user_attacker',
      movieId: 'movie_1',
      addedAt: '2020-01-01T00:00:00.000Z',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Orphaned watchlist record referencing nonexistent movie',
    collectionPath: 'users/user_attacker/watchlist/missing_movie',
    operation: 'create',
    actor: { uid: 'user_attacker', email: 'attacker@example.com', emailVerified: true },
    payload: {
      userId: 'user_attacker',
      movieId: 'missing_movie',
      addedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Unauthorized draft movie read by non-admin viewer',
    collectionPath: 'movies/draft_movie_1',
    operation: 'get',
    actor: { uid: 'user_viewer', email: 'viewer@example.com', emailVerified: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Value poisoning on movie viewCount counter update',
    collectionPath: 'movies/pub_movie_1',
    operation: 'update',
    actor: { uid: 'user_viewer', email: 'viewer@example.com', emailVerified: true },
    payload: {
      viewCount: 999999,
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Download record created for movie with isDownloadable=false',
    collectionPath: 'users/user_viewer/downloads/dl_1',
    operation: 'create',
    actor: { uid: 'user_viewer', email: 'viewer@example.com', emailVerified: true },
    payload: {
      userId: 'user_viewer',
      movieId: 'pub_stream_only_movie',
      movieTitle: 'Stream Only',
      quality: '1080p',
      fileSizeBytes: 1024,
      downloadedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immortal field createdAt mutation on user update',
    collectionPath: 'users/user_viewer',
    operation: 'update',
    actor: { uid: 'user_viewer', email: 'viewer@example.com', emailVerified: true },
    payload: {
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Path ID poisoning with illegal characters',
    collectionPath: 'users/user_viewer/watchlist/bad$id!',
    operation: 'create',
    actor: { uid: 'user_viewer', email: 'viewer@example.com', emailVerified: true },
    payload: {
      userId: 'user_viewer',
      movieId: 'bad$id!',
      addedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Insecure non-HTTPS streamUrl or invalid genres type on movie create',
    collectionPath: 'movies/bad_movie_1',
    operation: 'create',
    actor: { uid: 'admin_uid', email: 'shaniltyra62@gmail.com', emailVerified: true },
    payload: {
      title: 'Bad Movie',
      slug: 'bad-movie',
      description: 'Valid length synopsis for bad movie test.',
      releaseYear: 2026,
      durationMinutes: 90,
      genres: [123],
      quality: '1080p',
      fileSizeBytes: 0,
      streamUrl: 'http://insecure.example.com/movie.mp4',
      subtitleLabel: 'English',
      isPublished: true,
      isFeatured: false,
      isDownloadable: false,
      viewCount: 0,
      downloadCount: 0,
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
];
