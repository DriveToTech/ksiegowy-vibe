import { describe, expect, it, vi } from 'vitest';

vi.mock('next/font/google', () => ({
  Sora: () => ({ variable: 'sora' }),
  IBM_Plex_Mono: () => ({ variable: 'ibm-plex-mono' }),
}));
vi.mock('next/script', () => ({ default: () => null }));
vi.mock('../components/brand/assets/ksiegowy-vibe-mark.svg', () => ({ default: { src: '/mark.svg' } }));
vi.mock('./globals.css', () => ({}));

describe('viewport', () => {
  it('extends the page under device safe areas and tints browser chrome per color scheme', async () => {
    const { viewport } = await import('./layout');

    expect(viewport).toEqual({
      viewportFit: 'cover',
      themeColor: [
        { media: '(prefers-color-scheme: light)', color: '#E4E8F4' },
        { media: '(prefers-color-scheme: dark)', color: '#080A14' },
      ],
    });
  });
});
