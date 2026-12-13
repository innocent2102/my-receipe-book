import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import { Providers } from '../providers/Providers';

/** The single typeface used across the whole app (see theme/theme.ts and globals.css). */
const appFont = Plus_Jakarta_Sans({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-app',
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fdf8f6' },
    { media: '(prefers-color-scheme: dark)', color: '#121417' },
  ],
};

export const metadata: Metadata = {
  title: 'My Recipe Book',
  description: 'Create and save your own recipes, access your favorites instantly, and generate grocery lists in seconds.',
  manifest: '/manifest.json',
  icons: {
    icon: [
      { url: '/icon-192x192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: { url: '/apple-touch-icon.png', sizes: '180x180' },
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="pl" suppressHydrationWarning className={appFont.variable}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
