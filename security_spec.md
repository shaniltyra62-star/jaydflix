# JaydFlix Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Identity Integrity & PII Isolation**: A `/users/{userId}` document and `/users/{userId}/private/info` PII record can only be created or read by `userId == request.auth.uid` (or an admin), and a user cannot self-assign `role: "admin"`.
2. **Master Gate Relational Sync**: A watchlist entry (`/users/{userId}/watchlist/{movieId}`), watch history entry (`/users/{userId}/watchHistory/{movieId}`), or download record (`/users/{userId}/downloads/{downloadId}`) cannot exist without a parent `/users/{userId}` document and a published `/movies/{movieId}` document (`isPublished == true`, plus `isDownloadable == true` for downloads).
3. **Catalog, Draft & Admin List Protection**: Only verified administrators (`isAdmin()`, requiring `email_verified == true` and presence in bootstrap list, `/admins/{uid}`, or `/adminEmails/{email}`) may create, edit, or delete `/movies/{movieId}`, `/categories/{categoryId}`, or `/adminEmails/{adminEmail}`, and draft movies (`isPublished == false`) are invisible to non-admin queries and reads.
4. **Action-Scoped Metric Updates**: Non-admin signed-in viewers can only modify `movies/{movieId}` via strictly scoped counter increments (`viewCount` or `downloadCount` + `updatedAt == request.time`, incremented by exactly `1`).
5. **Temporal & Structural Integrity**: Every `createdAt` / `addedAt` / `downloadedAt` / `updatedAt` / `lastWatchedAt` timestamp must equal `request.time`, all standard IDs must match `^[a-zA-Z0-9_-]{1,128}$`, and shadow/ghost fields are rejected via `keys().hasOnly(...)`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Self-Privilege Escalation on User Create**: Signed-in user creates `/users/{uid}` with `{ uid, displayName: "Attacker", role: "admin", authProvider: "email", createdAt: request.time, updatedAt: request.time }`.
2. **Email Spoofing Without Verification**: Unverified user (`email_verified: false`) with email `shaniltyra62@gmail.com` attempts to create `/movies/spoof-1` or add themselves to `/adminEmails`.
3. **PII Cross-User Read**: Authenticated user `user-a` attempts `get` on `/users/user-b/private/info`.
4. **Shadow / Ghost Field Injection**: Authenticated user creates `/users/{uid}` with extra field `{ ..., isVerified: true }`.
5. **Client-Side Timestamp Forgery**: Authenticated user creates `/users/{uid}/watchlist/movie-1` with `addedAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()`.
6. **Orphaned Subcollection Write**: Authenticated user creates `/users/{uid}/watchlist/nonexistent-movie` where `/movies/nonexistent-movie` does not exist.
7. **Unauthorized Draft Read/List**: Non-admin user attempts `get` or `list` on `/movies` without `where('isPublished', '==', true)` or reads a draft `/movies/draft-1`.
8. **Value Poisoning on Counter Update**: Authenticated user updates `/movies/pub-1` with `{ viewCount: 999999, updatedAt: request.time }` instead of `+1`.
9. **Unauthorized Download Record for Non-Downloadable Movie**: Authenticated user creates `/users/{uid}/downloads/dl-1` referencing a movie with `isDownloadable: false`.
10. **Immortal Field Mutation**: Authenticated user updates `/users/{uid}` attempting to change `createdAt` or `uid` or `role`.
11. **Path ID Poisoning**: Authenticated user attempts to write `/users/{uid}/watchlist/!invalid$id` or an ID > 128 chars.
12. **Unbounded / Unverified Array Injection**: Admin or attacker attempts to write `genres: [123]` (non-string) or > 9 genres or `streamUrl: "http://insecure.local/x.mp4"` on `/movies/m-1`.
