import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@app/core", "@app/ai"],
  // One origin for the browser: /api/* goes to Express, so no CORS and first-party cookies.
  // Read at build time: the Docker image bakes in http://api:4000.
  async rewrites() {
    const api = process.env.API_URL ?? "http://localhost:4000";
    return [{ source: "/api/:path*", destination: `${api}/api/:path*` }];
  },
  experimental: {
    // Proxied bodies are cut at 10 MB by default. Uploads go up to 50 MB (Express enforces the
    // exact limit and returns 413); the extra 1 MB covers multipart overhead.
    proxyClientMaxBodySize: "51mb",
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
