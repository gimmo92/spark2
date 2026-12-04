import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // public domain for the links in emails (invites, password reset)
  env: { APP_URL: "https://free.tryspark.it" },
  cacheComponents: true,
  partialPrefetching: true,
  // shared Spark packages are TypeScript source: compile them with the app
  transpilePackages: ["@spark/core", "@spark/mbo", "@spark/transparency"],
  turbopack: {
    root: path.join(__dirname, "../.."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
