import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Legacy workspace deep links (pre-Qord landing page) redirect to /app/*.
  async redirects() {
    const routes = [
      "agreements",
      "approvals",
      "participants",
      "activity",
      "network",
      "settings",
    ];
    return [
      // /agreements/... → /app/agreements/... (and the bare routes)
      ...routes.map((r) => ({
        source: `/${r}`,
        destination: `/app/${r}`,
        permanent: false,
      })),
      ...routes.map((r) => ({
        source: `/${r}/:path*`,
        destination: `/app/${r}/:path*`,
        permanent: false,
      })),
    ];
  },
  // The backend's QoreChain SDK stack is Common/ESM-heavy; keep it external so
  // it is required at runtime from backend/node_modules instead of bundled.
  serverExternalPackages: [
    "@qorechain/pqc",
    "@qorechain/sdk",
    "@qorechain/qoresign",
    "@qorechain/evm",
    "@cosmjs/stargate",
    "@cosmjs/proto-signing",
    "@cosmjs/tendermint-rpc",
    "@cosmjs/cosmwasm-stargate",
    "@cosmjs/amino",
    "cosmjs-types",
    "micro-key-producer",
  ],
  webpack: (config) => {
    // The backend sources import each other with `.js` extensions (ESM/tsx
    // style); map those to the actual `.ts` files for the server bundle.
    config.resolve.extensionAlias = {
      ".js": [".ts", ".tsx", ".js"],
      ".mjs": [".mts", ".mjs"],
      ".cjs": [".cts", ".cjs"],
    };
    return config;
  },
};

export default nextConfig;
