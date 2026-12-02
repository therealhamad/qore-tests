import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The QoreChain PQC package ships ESM-only; leave it to the server bundle.
  serverExternalPackages: ["@qorechain/pqc"],
};

export default nextConfig;
