const isProd = process.env.NODE_ENV === 'production';
const internalHost = process.env.TAURI_DEV_HOST || 'localhost';

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Tauri has no Node server: export static HTML/JS (see v2.tauri.app/start/frontend/nextjs)
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
  assetPrefix: isProd ? undefined : `http://${internalHost}:3000`,
  devIndicators: false,
};

export default nextConfig;
