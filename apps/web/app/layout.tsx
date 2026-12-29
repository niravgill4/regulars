import '@fontsource-variable/hanken-grotesk';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import { colors, cssVariables } from '@regulars/design';
import { StoreProvider } from '@/components/store-provider';
import { ToastProvider } from '@/components/toast';

export const metadata: Metadata = {
  title: { default: 'Regulars', template: '%s | Regulars' },
  description: 'See what a route change would do to your regulars before you make it.',
  appleWebApp: { capable: true, title: 'Regulars' },
};
export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: colors.light.paper },
    { media: '(prefers-color-scheme: dark)', color: colors.dark.paper },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head><style dangerouslySetInnerHTML={{ __html: cssVariables() }} /></head>
      <body>
        <StoreProvider><ToastProvider>{children}</ToastProvider></StoreProvider>
      </body>
    </html>
  );
}
