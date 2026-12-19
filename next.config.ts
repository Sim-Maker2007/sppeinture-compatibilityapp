import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Self-contained server bundle for Docker / VPS deploys.
  output: 'standalone',
  serverExternalPackages: ['@libsql/client', 'libsql'],
  // Migrations are read from disk at runtime: ship them with the standalone build.
  outputFileTracingIncludes: { '/**': ['./drizzle/**/*'] },
  experimental: {
    // The auth proxy buffers request bodies; allow datasheet PDF uploads.
    proxyClientMaxBodySize: '30mb',
  },
};

export default nextConfig;
