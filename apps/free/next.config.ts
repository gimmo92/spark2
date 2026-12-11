import path from "node:path";
import type { NextConfig } from "next";
import { securityHeaders } from "../../packages/core/security-headers.mjs";

const nextConfig: NextConfig = {
  // anti-clickjacking, HSTS and other security headers on every page and API route
  headers: securityHeaders,
  // public domain for the links in emails (invites, password reset)
  env: { APP_URL: "https://free.tryspark.it" },
  cacheComponents: true,
  partialPrefetching: true,
  // shared Spark packages are TypeScript source: compile them with the app
  transpilePackages: ["@spark/core", "@spark/mbo", "@spark/transparency", "@spark/appraisal", "@spark/skills", "@spark/training", "@spark/okr", "@spark/climate"],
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
