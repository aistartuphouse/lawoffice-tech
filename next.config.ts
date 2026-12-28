import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: [
    "pdfjs-dist",
    "mammoth",
    "@google-cloud/storage",
    "@google-cloud/cloud-sql-connector",
    "google-auth-library",
    "@vercel/oidc",
  ],
  experimental: {
    serverActions: {
      bodySizeLimit: "25mb",
    },
  },
  // Every legal document lives on one page. Terms come first there, so links to a
  // section of the old terms page keep working.
  async redirects() {
    return [
      { source: "/terms", destination: "/legal", permanent: false },
      { source: "/privacy", destination: "/legal#privacy", permanent: false },
    ];
  },
  async headers() {
    const securityHeaders = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=()",
      },
      { key: "X-DNS-Prefetch-Control", value: "off" },
    ];
    if (process.env.VERCEL === "1") {
      securityHeaders.push({
        key: "Strict-Transport-Security",
        value: "max-age=31536000; includeSubDomains",
      });
    }
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
