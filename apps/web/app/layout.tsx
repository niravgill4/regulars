import '@fontsource-variable/schibsted-grotesk';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import { colors, cssVariables } from '@regulars/design';
import { StoreProvider } from '@/components/store-provider';
import { TipProvider } from '@/components/tip';
import { ToastProvider } from '@/components/toast';

export const metadata: Metadata = {
  // Each page's own layout.tsx names it, so a tab and a screen reader can tell pages apart.
  title: { default: 'Regulars', template: '%s | Regulars' },
  description: 'See what a route change would do to your regulars before you make it.',
  appleWebApp: { capable: true, title: 'Regulars' },
};
export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, viewportFit: 'cover',
  themeColor: colors.rail,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head><style dangerouslySetInnerHTML={{ __html: cssVariables() }} /></head>
      <body>
        <StoreProvider><ToastProvider><TipProvider>{children}</TipProvider></ToastProvider></StoreProvider>
      </body>
    </html>
  );
}
