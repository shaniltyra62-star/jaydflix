# CINEVA — Supabase & Vercel Deployment Guide

CINEVA (*Watch. Discover. Enjoy.*) runs on **Supabase** (Authentication, PostgreSQL with RLS, Realtime, and TUS Resumable Storage) and is pre-configured for **Vercel** (`vercel.json` + Serverless Functions):

- **Supabase Authentication**: Google OAuth (iframe popup + redirect support), Email/Password sign-up & sign-in, email verification resend/refresh, password recovery (`updateUser`), persistent sessions, and secure sign-out.
- **Supabase PostgreSQL**: `profiles`, `categories`, `movies`, `watchlist`, `watch_history`, `downloads`, security-definer `is_admin()` checks, role-escalation lock triggers, and atomic view/download RPCs (`SUPABASE_SCHEMA.sql`).
- **Supabase Cloud Storage (TUS Resumable Uploads)**: Direct-to-Storage 5 MB chunked resumable uploads (`tus-js-client`) with progress %, speed, ETA, pause/resume/cancel/retry, plus authorized `https://` media URL support (`SUPABASE_STORAGE.sql`).
- **Vercel Serverless Functions (`/api/*`)**:
  - `GET /api/health` — runtime & Supabase readiness check
  - `GET /api/config` — public Supabase URL/anon key hydration & upload limits
  - `POST /api/stream` — Supabase JWT verification, anti-SSRF URL validation, and Storage signed URL generation
  - `GET /api/auth-callback` (`/auth/callback`) — lightweight OAuth popup/redirect finisher
  - `POST /api/admin/bootstrap-claim` — optional server-side `app_metadata.role = 'admin'` custom claim sync when `SUPABASE_SERVICE_ROLE_KEY` is configured

---

## 1. Configure Your Supabase Project

1. Create or open a project in the [Supabase Dashboard](https://supabase.com/dashboard).
2. Open **SQL Editor** and run **`SUPABASE_SCHEMA.sql`** first, then run **`SUPABASE_STORAGE.sql`**.
3. Open **Authentication → Providers**:
   - Ensure **Email** is enabled (for Email/Password login, registration verification emails, and password resets).
   - Enable **Google** (add your Google OAuth Client ID & Secret).
4. Open **Authentication → URL Configuration**:
   - Set **Site URL** to your deployed domain (e.g., `https://your-cineva.vercel.app`).
   - Add **Redirect URLs**:
     - `http://localhost:3000/auth/callback`
     - `https://your-cineva.vercel.app/auth/callback`
     - Your AI Studio preview URL + `/auth/callback` if testing inside AI Studio.
5. Note on Supabase Storage Plan Limits:
   - **Free Plan**: Standard/TUS file uploads support up to **50 MB** per object. Use authorized `https://` CDN URLs for larger feature films without upgrading, or upload files <= 50 MB directly to Storage.
   - **Pro Plan**: Supports TUS resumable uploads up to **5 GB** directly from CINEVA Studio (`/admin`).

---

## 2. Environment Variables (Local `.env` & Vercel)

Set these variables in `.env` (for local Express) or **Vercel → Project Settings → Environment Variables**:

| Variable | Visibility | Purpose |
| :--- | :--- | :--- |
| `SUPABASE_URL` | Public | Your Supabase Project URL (`https://<ref>.supabase.co`) |
| `SUPABASE_ANON_KEY` | Public | Your Supabase `anon` public key |
| `VITE_SUPABASE_URL` | Public (optional) | Build-time Vite equivalent of `SUPABASE_URL` |
| `VITE_SUPABASE_ANON_KEY` | Public (optional) | Build-time Vite equivalent of `SUPABASE_ANON_KEY` |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-only** | Optional server key for custom JWT `app_metadata` admin claims and signed URLs (never expose in `VITE_*`) |
| `MAX_VIDEO_UPLOAD_BYTES` | Public (optional) | Configurable max upload limit in bytes (default `5368709120` = 5 GB) |

---

## 3. Deploying to Vercel

```bash
npm install -g vercel
vercel login
vercel --prod
```

Or connect your Git repository in [Vercel](https://vercel.com/new) — `vercel.json` automatically configures `npm run build`, `dist`, `/auth/callback` rewrites, COOP popup headers, and `/api/*` serverless routes.

---

## 4. Administrator Access

Authorized administrator accounts (`shaniltyra62@gmail.com`, `ashibufilms@movies.com`) are enforced by database triggers, RLS policies, and storage rules in `SUPABASE_SCHEMA.sql` and `SUPABASE_STORAGE.sql`. Regular users cannot escalate their own role.
