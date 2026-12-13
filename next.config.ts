import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  async redirects() {
    return [
      { source: "/register", destination: "/login", permanent: false },
      // The old one-event schedule page became How to play.
      { source: "/schedule", destination: "/how-to-play", permanent: true },
    ]
  },
};

export default nextConfig;
