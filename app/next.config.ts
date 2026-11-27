import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pyth's receiver SDK pulls in jito-ts, which carries its own old web3.js with an import the
  // bundler cannot resolve. None of it runs in the browser, so Node loads it at runtime instead of
  // the bundler trying to trace through it.
  // web3.js is deliberately NOT external: left to Node it is require()d at runtime, and its
  // rpc-websockets dependency pulls uuid 14, which is ESM-only — that throws ERR_REQUIRE_ESM on
  // the serverless runtime. Bundling it resolves the ESM/CJS interop at build time instead.
  serverExternalPackages: [
    "@pythnetwork/pyth-solana-receiver",
    "@pythnetwork/solana-utils",
    "jito-ts",
  ],
  // The agent game's spectator screen is embedded by byte's arena while it streams a run. Only that
  // page, and only that origin; everything else keeps the default.
  async headers() {
    return [
      {
        source: "/byte/watch/:run*",
        headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'self' https://app.bytearena.fun" }],
      },
    ];
  },
  images: {
    remotePatterns: [
      // Profile photos, from a short allowlist only: profiles are public and anyone can
      // write any URL into theirs. See components/Avatar.tsx.
      { protocol: "https", hostname: "pbs.twimg.com" },
      { protocol: "https", hostname: "avatars.githubusercontent.com" },
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
      { protocol: "https", hostname: "i.imgur.com" },
    ],
  },
};

export default nextConfig;
