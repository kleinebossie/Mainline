import { withSentryConfig } from "@sentry/nextjs";

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  transpilePackages: ["lucide-react"],
  async redirects() {
    // The landing page is static, so the session cookie decides here who skips it.
    // Auth.js splits a long cookie into numbered parts.
    const sessionCookies = [
      "authjs.session-token",
      "__Secure-authjs.session-token",
    ].flatMap((name) => [name, `${name}.0`]);
    return [
      ...sessionCookies.map((key) => ({
        source: "/",
        has: [{ type: "cookie", key }],
        destination: "/today",
        permanent: false,
      })),
      // Pages that moved.
      ...[
        ["/connections", "/settings#accounts"],
        ["/onboarding/constraints", "/onboarding"],
        ["/onboarding/reveal", "/today"],
        ["/train", "/today"],
      ].map(([source, destination]) => ({
        source,
        destination,
        permanent: true,
      })),
    ];
  },
  // Cross-origin isolation so multi-threaded stockfish.wasm (SharedArrayBuffer) works
  // client-side later (BUILD.md §6.5). Applied app-wide.
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          {
            key: "Content-Type",
            value: "application/javascript; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          { key: "Service-Worker-Allowed", value: "/" },
          {
            key: "Content-Security-Policy",
            value: "default-src 'self'; script-src 'self'",
          },
        ],
      },
      {
        source: "/(.*)",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  widenClientFileUpload: true,
  silent: !process.env.CI,
  webpack: { treeshake: { removeDebugLogging: true } },
  sourcemaps: {
    deleteSourcemapsAfterUpload: true,
  },
});
