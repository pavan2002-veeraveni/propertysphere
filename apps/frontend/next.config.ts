import type { NextConfig } from 'next';
import path from 'path';

const nextConfig: NextConfig = {
  output: process.env.VERCEL === '1' ? undefined : 'standalone',
  outputFileTracingRoot: path.join(__dirname, '../..'),
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
