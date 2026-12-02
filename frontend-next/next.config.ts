import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const api = process.env.API_PROXY ?? "http://127.0.0.1:8000";
const advisor = process.env.ADVISOR_PROXY ?? "http://127.0.0.1:8001";

/** A value from the project's .env (one folder up), which holds every key. */
function fromEnvFile(name: string): string {
  const here = typeof __dirname === "string" ? __dirname : process.cwd();
  let value = "";
  try {
    for (const line of readFileSync(join(here, "..", ".env"), "utf8").split(/\r?\n/)) {
      const match = /^\s*([A-Za-z_]\w*)=(.*)$/.exec(line);
      const found = match?.[1] === name ? match[2].trim().replace(/^(["'])(.*)\1$/, "$2") : "";
      if (found) value = found;
    }
  } catch {
    // no .env: the checkout explains that payments are unavailable
  }
  return value;
}

// The site needs only Stripe's publishable key, which is public by design. No other key reaches the build.
const stripeKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || fromEnvFile("STRIPE_PUBLISHABLE_KEY");

/** In development, the same paths CloudFront routes to the backend on AWS. Always one address, so no CORS. */
const development: NextConfig = {
  skipTrailingSlashRedirect: true, // Django's addresses end in "/"
  rewrites: async () => [
    { source: "/api/chat", destination: `${advisor}/api/chat` },
    { source: "/api/:path*/", destination: `${api}/api/:path*/` },
    { source: "/images/:path*", destination: `${api}/images/:path*` },
  ],
};

/** "next build" writes plain files to out/, which CloudFront serves from S3. */
const production: NextConfig = { output: "export" };

export default function config(phase: string): NextConfig {
  return {
    reactCompiler: true,
    env: stripeKey ? { NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: stripeKey } : {},
    images: {
      loader: "custom",
      loaderFile: "./src/lib/image-loader.ts",
      imageSizes: [64, 128, 256, 384], // both lists must match scripts/images.mjs
      deviceSizes: [640, 960],
    },
    turbopack: {
      rules: {
        "*.css": {
          loaders: ["@tailwindcss/turbopack"],
          as: "*.css",
        },
      },
    },
    ...(phase === PHASE_DEVELOPMENT_SERVER ? development : production),
  };
}
