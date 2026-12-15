/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Enable standalone output only in Docker builds; Vercel manages its own serverless packaging.
  output: process.env.BUILD_STANDALONE === "true" ? "standalone" : undefined,
};
module.exports = nextConfig;
