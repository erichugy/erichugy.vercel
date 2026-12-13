import path from "node:path";

/** @type {import('next').NextConfig} */
const nextConfig = {
  devIndicators: false,
  turbopack: {
    root: path.join(import.meta.dirname, "../.."),
  },
  async redirects() {
    return [
      {
        source: "/valentine-card",
        destination: "https://ning.erichugy.com",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
