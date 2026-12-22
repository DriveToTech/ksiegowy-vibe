import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import { Sora, IBM_Plex_Mono } from 'next/font/google';
import type { ReactNode } from 'react';
import brandMark from '../components/brand/assets/ksiegowy-vibe-mark.svg';
import { THEME_BOOTSTRAP_SCRIPT } from '../lib/theme';

import './globals.css';

const sora = Sora({
  subsets: ['latin', 'latin-ext'],
  weight: ['300', '400', '500', '600', '700'],
  variable: '--font-sora',
  display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500', '600'],
  variable: '--font-ibm-plex-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'ksiegowy-vibe.pl',
  description: 'Nowoczesny interfejs księgowy dla faktur, OCR i KSeF',
  icons: {
    icon: [{ url: brandMark.src, type: 'image/svg+xml' }],
  },
};

// Colors mirror --background in globals.css. The app theme comes from localStorage and defaults to
// light, so the prefers-color-scheme media query only approximates the browser chrome tint for
// users whose app theme differs from their OS setting.
export const viewport: Viewport = {
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#E4E8F4' },
    { media: '(prefers-color-scheme: dark)', color: '#080A14' },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="pl" data-theme="light" suppressHydrationWarning>
      <body className={`${sora.variable} ${ibmPlexMono.variable} app-frame flex h-dvh min-h-screen flex-col pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] text-foreground antialiased`}>
        <Script id="theme-bootstrap" strategy="beforeInteractive">
          {THEME_BOOTSTRAP_SCRIPT}
        </Script>
        {children}
      </body>
    </html>
  );
}
