import 'katex/dist/katex.min.css';
import Script from 'next/script';
import './globals.css';
import { AuthProvider } from '@/lib/auth';
import { SiteProvider } from '@/lib/site';
import { themeScript } from '@/lib/theme';
import { appearanceScript } from '@/lib/appearance';
import { fontVariables } from '@/lib/fonts';
import { TooltipProvider, ToastProvider } from '@/components/ui';

export const metadata = {
  title: 'Lumen',
  description: 'Lumen: an AI chat assistant that remembers you, reads your PDFs and chats in your language.',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  interactiveWidget: 'resizes-content',
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#FAF8F5' }, { media: '(prefers-color-scheme: dark)', color: '#141210' }],
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={fontVariables} suppressHydrationWarning>
      <body>
        {/* Run before React (Next puts them in <head>) so the page never flashes the wrong theme or look. */}
        <Script id="lumen-theme" strategy="beforeInteractive">{themeScript}</Script>
        <Script id="lumen-appearance" strategy="beforeInteractive">{appearanceScript}</Script>
        <AuthProvider><SiteProvider><TooltipProvider><ToastProvider>{children}</ToastProvider></TooltipProvider></SiteProvider></AuthProvider>
      </body>
    </html>
  );
}
