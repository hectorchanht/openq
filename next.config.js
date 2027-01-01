/** @type {import('next').NextConfig} */
const nextConfig = {
  // Gun subscriptions attach/detach in effects; StrictMode double-invocation
  // in dev would double-subscribe listeners.
  reactStrictMode: false,
  // Cloudflare Pages hosting (migrated off Vercel 2026-11-29): the app is
  // 100% client-side (no SSR/SSG data fetching), so ship a static export.
  // Unknown paths are served Pages' 404.html — which is this app's shell
  // (src/pages/404.js re-exports Home) — preserving room routing;
  // functions/_middleware.js makes that a 200 for room paths.
  output: 'export',
  images: { unoptimized: true },
  // The HTML is rendered once, here. Reading the clock during render would give
  // another year in the browser around New Year and break hydration.
  env: { BUILD_YEAR: String(new Date().getFullYear()) },
  // Same commit = same build, so .github/deploy/live-check.mjs can tell whether
  // production serves it (Next's default build id is random).
  generateBuildId: () => process.env.GITHUB_SHA || null,
}

module.exports = nextConfig
