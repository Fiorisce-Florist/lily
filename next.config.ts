import type { NextConfig } from "next";

const mediaUrl = process.env.R2_PUBLIC_BASE_URL;

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    // Sharp 0.35 loads libvips dynamically; include its native runtime in Vercel functions.
    "/api/admin/media/*": [
      "./node_modules/sharp/**/*",
      "./node_modules/@img/sharp-*/**/*",
    ],
  },
  images: {
    remotePatterns: [
      ...(mediaUrl ? [new URL(`${new URL(mediaUrl).origin}/**`)] : []),
      {
        protocol: "https",
        hostname: "media.istockphoto.com",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "www.google.com",
      },
      {
        protocol: "https",
        hostname: "*.googleusercontent.com",
      },
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
      },
      {
        protocol: "https",
        hostname: "github.com",
      },
      {
        protocol: "https",
        hostname: "avatars.githubusercontent.com",
      },
    ],
  },
};

export default nextConfig;
