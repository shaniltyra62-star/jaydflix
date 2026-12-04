# JaydFlix — Firebase & Vercel Production Deployment Guide

JaydFlix (*Watch. Discover. Enjoy.*) runs on **Firebase** (Authentication, Cloud Firestore, Cloud Storage, and Firebase Admin SDK) with **Vercel** hosting (`vercel.json` + `/api/*` Serverless Functions):

- **Firebase Authentication**: Google Sign-In (popup with automatic redirect fallback outside embedded frames), Email/Password sign-up & login, email verification banner/refresh, password reset, persistent browser sessions, and password updates.
- **Cloud Firestore**: Public non-PII user profiles, isolated PII subcollection (`/users/{uid}/private/info`), `movies`, `categories`, `admins`, `adminEmails`, `watchlist`, `watchHistory`, and `downloads` secured by `firestore.rules` and `firestore.indexes.json`.
- **Firebase Storage**: Direct-to-Storage resumable uploads (`uploadBytesResumable`) with progress, speed, ETA, pause/resume/cancel/retry, protected by `storage.rules`, plus support for external `https://` streams (YouTube, Vimeo, Google Drive, HLS `.m3u8`, Dropbox, MP4/WebM).
- **Vercel Serverless Functions (`/api/*`)**:
  - `GET /api/health` — Firebase & runtime readiness status
  - `GET /api/config` — Public runtime configuration and upload limits
  - `POST /api/admin/bootstrap-claim` — Verifies Firebase ID token and syncs trusted `admin` custom claims for authorized admins
  - `POST /api/upload-auth` — Admin-only upload pre-authorization and scoped Storage path generator
  - `GET / POST / PATCH / DELETE /api/movies` — Admin-only movie metadata management, publishing/unpublishing, and Storage cleanup
  - `POST / DELETE /api/admin/manage` — Admin-only category and authorized uploader email management
  - `POST / GET /api/stream` — Anti-SSRF URL validation, `isDownloadable` enforcement, and time-limited V4 signed Storage URL generation
  - `POST /api/stats` — Authenticated viewing counter, playback history sync, and download logging
  - `GET /api/auth-callback` (`/auth/callback`) — OAuth callback redirect helper

---

## 1. Configure Your Firebase Project (`jaydflix`)

1. Open [Firebase Console](https://console.firebase.google.com/project/jaydflix).
2. **Authentication → Sign-in method**:
   - Enable **Email/Password**.
   - Enable **Google** (select your support email).
   - Under **Authentication → Settings → Authorized domains**, add your production Vercel domain (`your-app.vercel.app`) and custom domains.
3. **Firestore Database**:
   - Create the `(default)` Firestore database.
   - Deploy `firestore.rules` and `firestore.indexes.json`:
     ```bash
     firebase deploy --only firestore
     ```
4. **Firebase Storage (Billing Note)**:
   - Open **Storage → Get Started** in Firebase Console.
   - **Important Billing Note**: Newer Firebase projects require upgrading from the free Spark tier to the **Blaze (pay-as-you-go)** billing plan before a Cloud Storage bucket can be created. If you prefer to stay on the free Spark tier without enabling Storage, JaydFlix Studio works immediately by publishing movies with authorized `https://` video links (YouTube, Google Drive, Vimeo, HLS `.m3u8`, Cloudflare/Bunny, or direct MP4 CDN URLs).
   - When Storage is active, deploy `storage.rules`:
     ```bash
     firebase deploy --only storage
     ```
5. **Service Account (for Vercel Admin SDK)**:
   - Open **Project Settings → Service accounts → Generate new private key**.
   - Copy `project_id`, `client_email`, and `private_key` into Vercel Environment Variables (never commit this JSON file to Git).

---

## 2. Vercel Environment Variables

Configure these in **Vercel → Project Settings → Environment Variables** (never prefix `FIREBASE_CLIENT_EMAIL` or `FIREBASE_PRIVATE_KEY` with `VITE_`):

| Variable | Scope | Purpose |
| :--- | :--- | :--- |
| `VITE_FIREBASE_API_KEY` | Browser | Firebase Web API key |
| `VITE_FIREBASE_AUTH_DOMAIN` | Browser | e.g. `jaydflix.firebaseapp.com` |
| `VITE_FIREBASE_PROJECT_ID` | Browser | e.g. `jaydflix` |
| `VITE_FIREBASE_STORAGE_BUCKET` | Browser | e.g. `jaydflix.firebasestorage.app` |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Browser | Firebase sender ID |
| `VITE_FIREBASE_APP_ID` | Browser | Firebase Web App ID |
| `VITE_FIREBASE_DATABASE_ID` | Browser | `(default)` |
| `FIREBASE_PROJECT_ID` | **Server-only** | Service account `project_id` |
| `FIREBASE_CLIENT_EMAIL` | **Server-only** | Service account `client_email` |
| `FIREBASE_PRIVATE_KEY` | **Server-only** | Service account PEM `private_key` |
| `FIREBASE_STORAGE_BUCKET` | **Server-only** | e.g. `jaydflix.firebasestorage.app` |
| `FIREBASE_DATABASE_ID` | **Server-only** | `(default)` |
| `VITE_MAX_VIDEO_UPLOAD_BYTES` | Browser (optional) | Max upload bytes (default `5368709120`) |
| `MAX_VIDEO_UPLOAD_BYTES` | Server (optional) | Server upload limit bytes |

---

## 3. Deploy to Vercel

- **Build command**: `npm run build`
- **Output directory**: `dist`
- **Install command**: `npm install`

```bash
npm install -g vercel
vercel login
vercel --prod
```

`vercel.json` automatically configures SPA rewrites (`/admin` and app views resolve to `/index.html`), `/auth/callback`, `Cross-Origin-Opener-Policy: same-origin-allow-popups` for Google Sign-In popups, and `/api/*` serverless routing.
