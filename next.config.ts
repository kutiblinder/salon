import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  serverExternalPackages: ['sharp'],
  // Localni custom domeni (npm run hosts:dev). Bez ovoga Next blokira /_next JS.
  allowedDevOrigins: [
    'ateljekosic.rs',
    'zenmasaza.rs',
    'bellanails.rs',
    'atelje.localhost',
    'zen.localhost',
    'bella.localhost',
  ],
  // Panel i admin ne treba da se pojave u pretrazi
  async headers() {
    return ['/admin/:path*', '/panel/:path*'].map((source) => ({
      source,
      headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
    }));
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '8mb',
    },
  },
};

export default nextConfig;
