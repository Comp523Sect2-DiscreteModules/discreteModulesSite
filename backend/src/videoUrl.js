// Validation for a lesson's video.
//
// The value is rendered as an <iframe src> on the student lecture page, so it
// must never be an arbitrary URL. Only YouTube links pass, and every accepted
// form (watch page, youtu.be short link, Shorts, an existing embed link, or the
// full <iframe> snippet from YouTube's Share > Embed) is rewritten into one
// canonical embed URL.

const MAX_LENGTH = 2048;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

const FORMAT_HELP =
  'Paste a YouTube link (for example https://www.youtube.com/watch?v=…) or ' +
  'the embed code from YouTube’s Share > Embed.';

function extractId(url) {
  if (url.hostname === 'youtu.be') return url.pathname.split('/')[1] ?? '';
  if (!YOUTUBE_HOSTS.has(url.hostname)) return null;

  if (url.pathname === '/watch') return url.searchParams.get('v') ?? '';
  const match = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/]+)/);
  return match ? match[1] : '';
}

/**
 * Turns whatever an admin pasted into a clean YouTube embed URL.
 * An empty value means "remove the video".
 *
 * @param {unknown} input
 * @returns {{ value: string | null } | { error: string }}
 */
export function normalizeVideoUrl(input) {
  if (input === null || input === undefined) return { value: null };
  if (typeof input !== 'string') {
    return { error: 'video_url must be a string.' };
  }

  let raw = input.trim();
  if (raw === '') return { value: null };
  if (raw.length > MAX_LENGTH) return { error: 'That video link is too long.' };

  // Pasted embed code: pull the URL out of src="...".
  if (raw.startsWith('<')) {
    const match = raw.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
    if (!match) {
      return {
        error: `Couldn't find a link in that embed code. ${FORMAT_HELP}`,
      };
    }
    raw = match[1].replace(/&amp;/gi, '&').trim();
  }

  let url;
  try {
    url = new URL(raw);
  } catch {
    return { error: `That doesn't look like a valid link. ${FORMAT_HELP}` };
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { error: 'The video link must start with https://.' };
  }

  const id = extractId(url);
  if (id === null) {
    return { error: `Only YouTube videos are supported. ${FORMAT_HELP}` };
  }
  if (!VIDEO_ID.test(id)) {
    return {
      error: `That YouTube link doesn't point to a video. ${FORMAT_HELP}`,
    };
  }

  return { value: `https://www.youtube.com/embed/${id}` };
}
