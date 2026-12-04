import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // shared Spark packages are TypeScript source: compile them with the app
  transpilePackages: ["@spark/core", "@spark/mbo", "@spark/transparency", "@spark/appraisal", "@spark/skills", "@spark/training"],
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
