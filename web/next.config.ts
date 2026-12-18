import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{
      source: "/_next/static/:path*.js",
      headers: [
        { key: "Content-Security-Policy", value: "default-src 'none'; script-src 'unsafe-eval' 'wasm-unsafe-eval' https://cdn.jsdelivr.net/pyodide/v0.27.5/full/; connect-src https://cdn.jsdelivr.net/pyodide/v0.27.5/full/; worker-src 'none'" },
        { key: "X-Content-Type-Options", value: "nosniff" },
      ],
    }];
  },
};

export default nextConfig;
