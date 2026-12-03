-- ============================================================================
-- CINEVA — Supabase PostgreSQL Schema, RLS Policies, Triggers, Indexes & RPCs
-- Idempotent: Safe to run repeatedly in Supabase Dashboard -> SQL Editor.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. TABLES
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  display_name text NOT NULL,
  avatar_url text,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  email_verified boolean NOT NULL DEFAULT false,
  auth_provider text NOT NULL DEFAULT 'email' CHECK (auth_provider IN ('google', 'email')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  slug text NOT NULL UNIQUE,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.movies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text NOT NULL,
  release_year integer NOT NULL CHECK (release_year BETWEEN 1895 AND 2035),
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 1 AND 1000),
  genres text[] NOT NULL DEFAULT '{}',
  quality text NOT NULL DEFAULT '1080p' CHECK (quality IN ('720p', '1080p', '4K')),
  file_size_bytes bigint NOT NULL DEFAULT 0 CHECK (file_size_bytes >= 0),
  poster_url text,
  stream_url text NOT NULL,
  trailer_url text,
  subtitle_url text,
  subtitle_label text NOT NULL DEFAULT 'English',
  video_storage_path text,
  poster_storage_path text,
  trailer_storage_path text,
  subtitle_storage_path text,
  is_published boolean NOT NULL DEFAULT true,
  is_featured boolean NOT NULL DEFAULT false,
  is_downloadable boolean NOT NULL DEFAULT true,
  view_count bigint NOT NULL DEFAULT 0 CHECK (view_count >= 0),
  download_count bigint NOT NULL DEFAULT 0 CHECK (download_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.watchlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  movie_id uuid NOT NULL REFERENCES public.movies(id) ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, movie_id)
);

CREATE TABLE IF NOT EXISTS public.watch_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  movie_id uuid NOT NULL REFERENCES public.movies(id) ON DELETE CASCADE,
  progress_seconds integer NOT NULL DEFAULT 0 CHECK (progress_seconds >= 0 AND progress_seconds <= 86400),
  duration_seconds integer NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0 AND duration_seconds <= 86400),
  completed boolean NOT NULL DEFAULT false,
  last_watched_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, movie_id)
);

CREATE TABLE IF NOT EXISTS public.downloads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  movie_id uuid NOT NULL REFERENCES public.movies(id) ON DELETE CASCADE,
  movie_title text NOT NULL,
  quality text NOT NULL DEFAULT '1080p',
  file_size_bytes bigint NOT NULL DEFAULT 0 CHECK (file_size_bytes >= 0),
  downloaded_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. INDEXES
-- ----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_movies_published_created
  ON public.movies (is_published, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_movies_featured_created
  ON public.movies (is_published, is_featured, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_movies_genres_gin
  ON public.movies USING gin (genres);

CREATE INDEX IF NOT EXISTS idx_categories_sort
  ON public.categories (sort_order ASC, name ASC);

CREATE INDEX IF NOT EXISTS idx_watchlist_user_added
  ON public.watchlist (user_id, added_at DESC);

CREATE INDEX IF NOT EXISTS idx_watch_history_user_recent
  ON public.watch_history (user_id, last_watched_at DESC);

CREATE INDEX IF NOT EXISTS idx_downloads_user_recent
  ON public.downloads (user_id, downloaded_at DESC);

-- ----------------------------------------------------------------------------
-- 3. SECURITY HELPER FUNCTIONS & TRIGGERS
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_categories_updated_at ON public.categories;
CREATE TRIGGER trg_categories_updated_at
  BEFORE UPDATE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_movies_updated_at ON public.movies;
CREATE TRIGGER trg_movies_updated_at
  BEFORE UPDATE ON public.movies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Prevent client-side privilege escalation on profiles.role
CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    IF current_setting('role', true) <> 'service_role' AND auth.role() <> 'service_role' THEN
      RAISE EXCEPTION 'Unauthorized attempt to modify account role.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_lock_role ON public.profiles;
CREATE TRIGGER trg_profiles_lock_role
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_profile_role_escalation();

-- Trusted admin check: verifies profile role OR signed app_metadata claim OR verified admin email
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    auth.uid() IS NOT NULL AND (
      EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = auth.uid()
          AND p.role = 'admin'
          AND p.email_verified = true
      )
      OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
      OR (
        lower(coalesce(auth.jwt() ->> 'email', '')) IN (
          'shaniltyra62@gmail.com',
          'ashibufilms@movies.com'
        )
        AND EXISTS (
          SELECT 1 FROM auth.users u
          WHERE u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL
        )
      )
    );
$$;

-- Sync new or updated auth.users rows into public.profiles
CREATE OR REPLACE FUNCTION public.handle_auth_user_sync()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_verified boolean;
  v_provider text;
  v_display_name text;
  v_avatar text;
  v_role text;
BEGIN
  v_email := lower(coalesce(NEW.email, ''));
  v_verified := (NEW.email_confirmed_at IS NOT NULL);
  v_provider := CASE
    WHEN coalesce(NEW.raw_app_meta_data ->> 'provider', '') = 'google' THEN 'google'
    ELSE 'email'
  END;
  v_display_name := coalesce(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'display_name'), ''),
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(trim(NEW.raw_user_meta_data ->> 'name'), ''),
    NULLIF(split_part(v_email, '@', 1), ''),
    'Viewer'
  );
  v_avatar := NULLIF(
    coalesce(NEW.raw_user_meta_data ->> 'avatar_url', NEW.raw_user_meta_data ->> 'picture', ''),
    ''
  );
  v_role := CASE
    WHEN v_verified AND v_email IN ('shaniltyra62@gmail.com', 'ashibufilms@movies.com') THEN 'admin'
    WHEN coalesce(NEW.raw_app_meta_data ->> 'role', '') = 'admin' THEN 'admin'
    ELSE 'user'
  END;

  INSERT INTO public.profiles (
    id, email, display_name, avatar_url, role, email_verified, auth_provider
  )
  VALUES (
    NEW.id,
    coalesce(NEW.email, ''),
    left(v_display_name, 80),
    left(v_avatar, 500),
    v_role,
    v_verified,
    v_provider
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    email_verified = EXCLUDED.email_verified,
    avatar_url = COALESCE(public.profiles.avatar_url, EXCLUDED.avatar_url),
    auth_provider = CASE
      WHEN public.profiles.auth_provider = 'google' OR EXCLUDED.auth_provider = 'google' THEN 'google'
      ELSE 'email'
    END,
    role = CASE
      WHEN v_verified AND v_email IN ('shaniltyra62@gmail.com', 'ashibufilms@movies.com') THEN 'admin'
      WHEN coalesce(NEW.raw_app_meta_data ->> 'role', '') = 'admin' THEN 'admin'
      ELSE public.profiles.role
    END,
    updated_at = now();

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_or_updated ON auth.users;
CREATE TRIGGER on_auth_user_created_or_updated
  AFTER INSERT OR UPDATE OF email, email_confirmed_at, raw_user_meta_data, raw_app_meta_data
  ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_auth_user_sync();

-- ----------------------------------------------------------------------------
-- 4. RPC FUNCTIONS (ATOMIC VIEW COUNTERS, DOWNLOAD RECORDS, ADMIN STATS)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.increment_movie_view(p_movie_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.movies
  SET view_count = view_count + 1
  WHERE id = p_movie_id
    AND is_published = true;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_authorized_download(
  p_movie_id uuid,
  p_quality text DEFAULT '1080p',
  p_file_size_bytes bigint DEFAULT 0
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_movie record;
  v_clean_quality text;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to record download.';
  END IF;

  SELECT id, title, quality, file_size_bytes, is_published, is_downloadable
  INTO v_movie
  FROM public.movies
  WHERE id = p_movie_id;

  IF NOT FOUND OR NOT v_movie.is_published OR NOT v_movie.is_downloadable THEN
    RAISE EXCEPTION 'Movie is unavailable for authorized download.';
  END IF;

  v_clean_quality := CASE
    WHEN p_quality IN ('720p', '1080p', '4K') THEN p_quality
    ELSE v_movie.quality
  END;

  INSERT INTO public.downloads (
    user_id, movie_id, movie_title, quality, file_size_bytes
  ) VALUES (
    v_uid,
    v_movie.id,
    left(v_movie.title, 160),
    v_clean_quality,
    GREATEST(0, coalesce(p_file_size_bytes, v_movie.file_size_bytes, 0))
  );

  UPDATE public.movies
  SET download_count = download_count + 1
  WHERE id = v_movie.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_admin_dashboard_stats()
RETURNS TABLE (
  total_movies bigint,
  published_movies bigint,
  total_users bigint,
  total_views bigint,
  total_downloads bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator permissions required.';
  END IF;

  RETURN QUERY
  SELECT
    (SELECT count(*) FROM public.movies)::bigint,
    (SELECT count(*) FROM public.movies WHERE is_published = true)::bigint,
    (SELECT count(*) FROM public.profiles)::bigint,
    (SELECT coalesce(sum(view_count), 0) FROM public.movies)::bigint,
    (SELECT coalesce(sum(download_count), 0) FROM public.movies)::bigint;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY (RLS)
-- ----------------------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.movies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.watchlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.watch_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.downloads ENABLE ROW LEVEL SECURITY;

-- profiles
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin" ON public.profiles
  FOR SELECT USING (auth.uid() = id OR public.is_admin());

DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own" ON public.profiles
  FOR INSERT WITH CHECK (auth.uid() = id AND role = 'user');

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- categories
DROP POLICY IF EXISTS "categories_select_public" ON public.categories;
CREATE POLICY "categories_select_public" ON public.categories
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "categories_admin_insert" ON public.categories;
CREATE POLICY "categories_admin_insert" ON public.categories
  FOR INSERT WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "categories_admin_update" ON public.categories;
CREATE POLICY "categories_admin_update" ON public.categories
  FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "categories_admin_delete" ON public.categories;
CREATE POLICY "categories_admin_delete" ON public.categories
  FOR DELETE USING (public.is_admin());

-- movies
DROP POLICY IF EXISTS "movies_select_published_or_admin" ON public.movies;
CREATE POLICY "movies_select_published_or_admin" ON public.movies
  FOR SELECT USING (is_published = true OR public.is_admin());

DROP POLICY IF EXISTS "movies_admin_insert" ON public.movies;
CREATE POLICY "movies_admin_insert" ON public.movies
  FOR INSERT WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "movies_admin_update" ON public.movies;
CREATE POLICY "movies_admin_update" ON public.movies
  FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "movies_admin_delete" ON public.movies;
CREATE POLICY "movies_admin_delete" ON public.movies
  FOR DELETE USING (public.is_admin());

-- watchlist
DROP POLICY IF EXISTS "watchlist_own_all" ON public.watchlist;
CREATE POLICY "watchlist_own_all" ON public.watchlist
  FOR ALL USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- watch_history
DROP POLICY IF EXISTS "watch_history_own_all" ON public.watch_history;
CREATE POLICY "watch_history_own_all" ON public.watch_history
  FOR ALL USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- downloads
DROP POLICY IF EXISTS "downloads_select_own" ON public.downloads;
CREATE POLICY "downloads_select_own" ON public.downloads
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "downloads_insert_own" ON public.downloads;
CREATE POLICY "downloads_insert_own" ON public.downloads
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.movies m
      WHERE m.id = movie_id AND m.is_published = true AND m.is_downloadable = true
    )
  );

-- ----------------------------------------------------------------------------
-- 6. SEED DEFAULT CATEGORIES & REALTIME PUBLICATION
-- ----------------------------------------------------------------------------

INSERT INTO public.categories (name, slug, sort_order) VALUES
  ('Action', 'action', 1),
  ('Comedy', 'comedy', 2),
  ('Horror', 'horror', 3),
  ('Romance', 'romance', 4),
  ('Adventure', 'adventure', 5),
  ('Animation', 'animation', 6),
  ('Drama', 'drama', 7),
  ('Science Fiction', 'science-fiction', 8),
  ('Thriller', 'thriller', 9)
ON CONFLICT (slug) DO NOTHING;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.movies;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.categories;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
