/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Browser tests run a second dev server (port 5231) that builds into its own folder.
  ...(process.env.NEXT_DIST_DIR && { distDir: process.env.NEXT_DIST_DIR }),
  // The dev-only badge sat on top of the account name in the sidebar.
  devIndicators: { position: 'bottom-right' },
};

export default nextConfig;
