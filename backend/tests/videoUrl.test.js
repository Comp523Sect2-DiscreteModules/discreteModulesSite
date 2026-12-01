import { describe, it, expect } from 'vitest';
import { normalizeVideoUrl } from '../src/videoUrl.js';

const ID = 'dQw4w9WgXcQ';
const EMBED = `https://www.youtube.com/embed/${ID}`;

describe('normalizeVideoUrl', () => {
  it.each([null, undefined, '', '   '])(
    'treats %j as "remove the video"',
    (input) => {
      expect(normalizeVideoUrl(input)).toEqual({ value: null });
    },
  );

  it('rejects non-string input', () => {
    expect(normalizeVideoUrl(123)).toEqual({
      error: 'video_url must be a string.',
    });
  });

  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=42s&list=PL123`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube-nocookie.com/embed/${ID}?rel=0`,
    `  https://www.youtube.com/watch?v=${ID}  `,
  ])('turns %s into the canonical embed URL', (input) => {
    expect(normalizeVideoUrl(input)).toEqual({ value: EMBED });
  });

  it('extracts the URL from a pasted <iframe> snippet', () => {
    const snippet = `<iframe width="560" height="315" src="${EMBED}?si=x&amp;start=5" title="YouTube video player" allowfullscreen></iframe>`;
    expect(normalizeVideoUrl(snippet)).toEqual({ value: EMBED });
  });

  it('rejects embed code with no src', () => {
    expect(normalizeVideoUrl('<iframe></iframe>').error).toMatch(
      /Couldn't find a link/,
    );
  });

  it('rejects text that is not a URL', () => {
    expect(normalizeVideoUrl('my favourite video').error).toMatch(/valid link/);
  });

  it.each([
    'https://vimeo.com/123456',
    'https://example.com/watch?v=dQw4w9WgXcQ',
    // Lookalike hosts must not slip through.
    `https://youtube.com.evil.example/watch?v=${ID}`,
    `https://evil.example/https://www.youtube.com/watch?v=${ID}`,
  ])('rejects %s (not YouTube)', (input) => {
    expect(normalizeVideoUrl(input).error).toMatch(/Only YouTube/);
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'ftp://www.youtube.com/watch?v=dQw4w9WgXcQ',
  ])('rejects the %s scheme', (input) => {
    expect(normalizeVideoUrl(input).error).toBeDefined();
  });

  it.each([
    'https://www.youtube.com/',
    'https://www.youtube.com/watch',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/@somechannel',
    'https://www.youtube.com/embed/REPLACE_WITH_VIDEO_ID',
    'https://youtu.be/',
  ])('rejects %s (no valid video id)', (input) => {
    expect(normalizeVideoUrl(input).error).toMatch(/doesn't point to a video/);
  });

  it('rejects an overlong value', () => {
    expect(
      normalizeVideoUrl(`https://youtu.be/${'a'.repeat(3000)}`).error,
    ).toBe('That video link is too long.');
  });
});
