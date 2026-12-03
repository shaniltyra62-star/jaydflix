export type MediaPlaybackKind = 'direct' | 'hls' | 'embed' | 'invalid';

export interface ResolvedMediaSource {
  kind: MediaPlaybackKind;
  providerName: string;
  originalUrl: string;
  playbackUrl: string;
  externalOpenUrl: string;
  downloadableDirectly: boolean;
  label: string;
  isUncertainExtensionless?: boolean;
}

const DIRECT_VIDEO_EXTENSION_RE = /\.(mp4|webm|mov|m4v|ogv|ogg)(?:$|[?#])/i;
const HLS_MANIFEST_RE = /\.m3u8(?:$|[?#])/i;

/**
 * Extracts a clean https:// URL from either a plain URL or a pasted <iframe src="..."> snippet.
 */
export function extractMediaUrlInput(rawInput: string): string {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return '';

  const iframeSrcMatch = /<iframe[^>]+src\s*=\s*["']([^"']+)["']/i.exec(trimmed);
  if (iframeSrcMatch && iframeSrcMatch[1]) {
    return iframeSrcMatch[1].trim();
  }

  return trimmed;
}

export function isValidSecureMediaUrl(rawInput: string): boolean {
  const cleaned = extractMediaUrlInput(rawInput);
  if (!cleaned || cleaned.length > 2000) return false;
  try {
    const parsed = new URL(cleaned);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function normalizeDropboxDirectUrl(parsed: URL): string {
  const next = new URL(parsed.toString());
  if (next.hostname.endsWith('dropbox.com')) {
    next.searchParams.delete('dl');
    next.searchParams.set('raw', '1');
  }
  return next.toString();
}

export function resolveMediaSource(rawInput: string): ResolvedMediaSource {
  const cleaned = extractMediaUrlInput(rawInput);
  if (!cleaned) {
    return {
      kind: 'invalid',
      providerName: 'None',
      originalUrl: '',
      playbackUrl: '',
      externalOpenUrl: '',
      downloadableDirectly: false,
      label: 'No media URL provided',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:') {
      return {
        kind: 'invalid',
        providerName: 'Unsupported',
        originalUrl: cleaned,
        playbackUrl: '',
        externalOpenUrl: '',
        downloadableDirectly: false,
        label: 'Only https:// links are permitted',
      };
    }
  } catch {
    return {
      kind: 'invalid',
      providerName: 'Invalid',
      originalUrl: cleaned,
      playbackUrl: '',
      externalOpenUrl: '',
      downloadableDirectly: false,
      label: 'Invalid URL format',
    };
  }

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname;

  // 1. YouTube & YouTube NoCookie
  if (
    host === 'youtu.be' ||
    host === 'youtube.com' ||
    host === 'www.youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'www.youtube-nocookie.com' ||
    host === 'youtube-nocookie.com'
  ) {
    let videoId = '';
    if (host === 'youtu.be') {
      videoId = path.replace(/^\/+/, '').split('/')[0] || '';
    } else if (path.startsWith('/watch')) {
      videoId = parsed.searchParams.get('v') || '';
    } else if (path.startsWith('/embed/')) {
      videoId = path.slice('/embed/'.length).split('/')[0] || '';
    } else if (path.startsWith('/shorts/')) {
      videoId = path.slice('/shorts/'.length).split('/')[0] || '';
    } else if (path.startsWith('/live/')) {
      videoId = path.slice('/live/'.length).split('/')[0] || '';
    }

    if (videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
      const embedUrl = `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&modestbranding=1`;
      return {
        kind: 'embed',
        providerName: 'YouTube',
        originalUrl: cleaned,
        playbackUrl: embedUrl,
        externalOpenUrl: `https://www.youtube.com/watch?v=${videoId}`,
        downloadableDirectly: false,
        label: 'YouTube Embed Player',
      };
    }
  }

  // 2. Vimeo
  if (host === 'vimeo.com' || host === 'www.vimeo.com' || host === 'player.vimeo.com') {
    const match = /\/(?:video\/|channels\/[^/]+\/|groups\/[^/]+\/videos\/)?(\d{5,15})/.exec(
      path
    );
    if (match && match[1]) {
      const id = match[1];
      return {
        kind: 'embed',
        providerName: 'Vimeo',
        originalUrl: cleaned,
        playbackUrl: `https://player.vimeo.com/video/${id}?autoplay=1`,
        externalOpenUrl: `https://vimeo.com/${id}`,
        downloadableDirectly: false,
        label: 'Vimeo Embed Player',
      };
    }
  }

  // 3. Google Drive
  if (host === 'drive.google.com' || host === 'docs.google.com') {
    const fileMatch = /\/file\/d\/([a-zA-Z0-9_-]+)/.exec(path);
    const idParam = parsed.searchParams.get('id');
    const fileId = fileMatch?.[1] || (idParam && /^[a-zA-Z0-9_-]+$/.test(idParam) ? idParam : '');
    if (fileId) {
      return {
        kind: 'embed',
        providerName: 'Google Drive',
        originalUrl: cleaned,
        playbackUrl: `https://drive.google.com/file/d/${fileId}/preview`,
        externalOpenUrl: `https://drive.google.com/file/d/${fileId}/view`,
        downloadableDirectly: false,
        label: 'Google Drive Preview Player',
      };
    }
  }

  // 4. Dailymotion
  if (
    host === 'dailymotion.com' ||
    host === 'www.dailymotion.com' ||
    host === 'dai.ly'
  ) {
    const dmMatch =
      host === 'dai.ly'
        ? /^\/([a-zA-Z0-9]+)/.exec(path)
        : /\/(?:embed\/)?video\/([a-zA-Z0-9]+)/.exec(path);
    if (dmMatch && dmMatch[1]) {
      const id = dmMatch[1];
      return {
        kind: 'embed',
        providerName: 'Dailymotion',
        originalUrl: cleaned,
        playbackUrl: `https://www.dailymotion.com/embed/video/${id}?autoplay=1`,
        externalOpenUrl: `https://www.dailymotion.com/video/${id}`,
        downloadableDirectly: false,
        label: 'Dailymotion Embed Player',
      };
    }
  }

  // 5. Streamable
  if (host === 'streamable.com' || host === 'www.streamable.com') {
    const stMatch = /^\/(?:e\/)?([a-zA-Z0-9]{4,16})/.exec(path);
    if (stMatch && stMatch[1]) {
      const id = stMatch[1];
      return {
        kind: 'embed',
        providerName: 'Streamable',
        originalUrl: cleaned,
        playbackUrl: `https://streamable.com/e/${id}?autoplay=1`,
        externalOpenUrl: `https://streamable.com/${id}`,
        downloadableDirectly: false,
        label: 'Streamable Embed Player',
      };
    }
  }

  // 6. Loom
  if (host === 'loom.com' || host === 'www.loom.com') {
    const loomMatch = /^\/(?:share|embed)\/([a-zA-Z0-9]+)/.exec(path);
    if (loomMatch && loomMatch[1]) {
      const id = loomMatch[1];
      return {
        kind: 'embed',
        providerName: 'Loom',
        originalUrl: cleaned,
        playbackUrl: `https://www.loom.com/embed/${id}`,
        externalOpenUrl: `https://www.loom.com/share/${id}`,
        downloadableDirectly: false,
        label: 'Loom Embed Player',
      };
    }
  }

  // 7. OK.ru
  if (host === 'ok.ru' || host === 'www.ok.ru' || host === 'odnoklassniki.ru') {
    const okMatch = /\/(?:video|videoembed)\/(\d+)/.exec(path);
    if (okMatch && okMatch[1]) {
      return {
        kind: 'embed',
        providerName: 'OK.ru',
        originalUrl: cleaned,
        playbackUrl: `https://ok.ru/videoembed/${okMatch[1]}`,
        externalOpenUrl: `https://ok.ru/video/${okMatch[1]}`,
        downloadableDirectly: false,
        label: 'OK.ru Embed Player',
      };
    }
  }

  // 8. HLS Adaptive Streams (.m3u8)
  if (HLS_MANIFEST_RE.test(cleaned)) {
    return {
      kind: 'hls',
      providerName: 'HLS Stream',
      originalUrl: cleaned,
      playbackUrl: cleaned,
      externalOpenUrl: cleaned,
      downloadableDirectly: false,
      label: 'HLS (.m3u8) Adaptive Stream',
    };
  }

  // 9. Dropbox direct file normalization
  if (host.endsWith('dropbox.com') || host === 'dl.dropboxusercontent.com') {
    const directUrl = normalizeDropboxDirectUrl(parsed);
    return {
      kind: 'direct',
      providerName: 'Dropbox Direct',
      originalUrl: cleaned,
      playbackUrl: directUrl,
      externalOpenUrl: cleaned,
      downloadableDirectly: true,
      label: 'Dropbox Direct Video',
    };
  }

  // 10. Known Firebase Storage, Supabase Storage, Cloud Storage, or explicit video extensions
  if (
    DIRECT_VIDEO_EXTENSION_RE.test(cleaned) ||
    host === 'firebasestorage.googleapis.com' ||
    host === 'storage.googleapis.com' ||
    host.endsWith('.supabase.co')
  ) {
    const isFirebase = host === 'firebasestorage.googleapis.com';
    return {
      kind: 'direct',
      providerName: isFirebase ? 'Firebase Storage' : 'Direct Video',
      originalUrl: cleaned,
      playbackUrl: cleaned,
      externalOpenUrl: cleaned,
      downloadableDirectly: true,
      label: isFirebase ? 'Firebase Storage Direct Stream' : 'Direct Video File (MP4/WebM)',
    };
  }

  // 11. Bunny Stream / Cloudflare Stream / Generic Embed URLs
  const lowerUrl = cleaned.toLowerCase();
  if (
    host === 'iframe.mediadelivery.net' ||
    host.endsWith('videodelivery.net') ||
    host.endsWith('cloudflarestream.com') ||
    /\/(embed|player|e|v)\//i.test(path) ||
    path.endsWith('/embed') ||
    path.endsWith('/preview') ||
    path.endsWith('/iframe') ||
    host.startsWith('embed.') ||
    host.startsWith('player.') ||
    lowerUrl.includes('embed=')
  ) {
    return {
      kind: 'embed',
      providerName: host.replace(/^www\./, ''),
      originalUrl: cleaned,
      playbackUrl: cleaned,
      externalOpenUrl: cleaned,
      downloadableDirectly: false,
      label: `External Embed (${host.replace(/^www\./, '')})`,
    };
  }

  // 12. Fallback: Extensionless HTTPS URL (attempt direct <video>, with embed fallback available)
  return {
    kind: 'direct',
    providerName: host.replace(/^www\./, ''),
    originalUrl: cleaned,
    playbackUrl: cleaned,
    externalOpenUrl: cleaned,
    downloadableDirectly: true,
    isUncertainExtensionless: true,
    label: `External HTTPS Video (${host.replace(/^www\./, '')})`,
  };
}
