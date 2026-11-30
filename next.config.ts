import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server bundle for the production Docker image.
  output: "standalone",
  cacheComponents: true,
  serverExternalPackages: ["knex", "better-sqlite3"],
  partialPrefetching: true,
};

export default nextConfig;
