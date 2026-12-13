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
      // Short links to share: the résumé may be replaced, so it is not cached as permanent.
      { source: "/resume", destination: "/Eric_Huang_Software-can.pdf", permanent: false },
      { source: "/linkedin", destination: "https://www.linkedin.com/in/erichugy/", permanent: true },
      { source: "/github", destination: "https://github.com/erichugy", permanent: true },
    ];
  },
};

export default nextConfig;
