-- ============================================================================
-- CINEVA — Supabase Storage Buckets & Object Security Rules
-- Run AFTER SUPABASE_SCHEMA.sql in Supabase Dashboard -> SQL Editor.
-- Note: Supabase Free Tier enforces a 50 MB per-object upload limit.
-- Upgrading Supabase Storage to Pro allows up to 5 GB resumable TUS uploads.
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'movie-videos',
    'movie-videos',
    true,
    5368709120,
    ARRAY['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v']
  ),
  (
    'movie-trailers',
    'movie-trailers',
    true,
    536870912,
    ARRAY['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v']
  ),
  (
    'movie-posters',
    'movie-posters',
    true,
    15728640,
    ARRAY['image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'movie-subtitles',
    'movie-subtitles',
    true,
    5242880,
    ARRAY['text/vtt', 'application/octet-stream']
  )
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Public read access for published streaming assets
DROP POLICY IF EXISTS "cineva_storage_public_read" ON storage.objects;
CREATE POLICY "cineva_storage_public_read"
  ON storage.objects FOR SELECT
  USING (bucket_id IN ('movie-videos', 'movie-trailers', 'movie-posters', 'movie-subtitles'));

-- Admin-only insert
DROP POLICY IF EXISTS "cineva_storage_admin_insert" ON storage.objects;
CREATE POLICY "cineva_storage_admin_insert"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id IN ('movie-videos', 'movie-trailers', 'movie-posters', 'movie-subtitles')
    AND public.is_admin()
  );

-- Admin-only update (required for TUS x-upsert chunk resumes)
DROP POLICY IF EXISTS "cineva_storage_admin_update" ON storage.objects;
CREATE POLICY "cineva_storage_admin_update"
  ON storage.objects FOR UPDATE
  USING (
    bucket_id IN ('movie-videos', 'movie-trailers', 'movie-posters', 'movie-subtitles')
    AND public.is_admin()
  )
  WITH CHECK (
    bucket_id IN ('movie-videos', 'movie-trailers', 'movie-posters', 'movie-subtitles')
    AND public.is_admin()
  );

-- Admin-only delete
DROP POLICY IF EXISTS "cineva_storage_admin_delete" ON storage.objects;
CREATE POLICY "cineva_storage_admin_delete"
  ON storage.objects FOR DELETE
  USING (
    bucket_id IN ('movie-videos', 'movie-trailers', 'movie-posters', 'movie-subtitles')
    AND public.is_admin()
  );
