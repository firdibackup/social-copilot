import type { MetadataRoute } from 'next'

/** The web app manifest: the name and icon a phone uses when Carousely is added to the home screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Carousely',
    short_name: 'Carousely',
    description: 'Konten Instagram dibuat AI, tayang otomatis.',
    start_url: '/',
    display: 'standalone',
    background_color: '#f8f8fc',
    theme_color: '#f8f8fc',
    icons: [{ src: '/icon.png', sizes: '192x192', type: 'image/png' }],
  }
}
