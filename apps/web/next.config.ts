import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@app/core"],
  // One origin for the browser: /api/* goes to Express, so no CORS and first-party cookies.
  // Read at build time: the Docker image bakes in http://api:4000.
  async rewrites() {
    const api = process.env.API_URL ?? "http://localhost:4000";
    return [{ source: "/api/:path*", destination: `${api}/api/:path*` }];
  },
  cacheComponents: true,
  partialPrefetching: true,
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
