import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // PGlite loads its WASM and data files from disk at runtime, so it must stay out of the bundle.
  serverExternalPackages: ["@electric-sql/pglite"],
  // Settings is tabs, each its own page; Connections used to be a top-level page.
  async redirects() {
    return [
      { source: "/settings", destination: "/settings/connections", permanent: false },
      { source: "/connections", destination: "/settings/connections", permanent: false },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
