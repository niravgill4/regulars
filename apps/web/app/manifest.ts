import type { MetadataRoute } from 'next';
import { colors } from '@regulars/design';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Regulars', short_name: 'Regulars', start_url: '/', display: 'standalone',
    background_color: colors.paper, theme_color: colors.rail,
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
