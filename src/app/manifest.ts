import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Fiorisce Florist",
    short_name: "Fiorisce",
    description: "Handcrafted floral arrangements for every occasion.",
    start_url: "/",
    display: "standalone",
    background_color: "#fffaf0",
    theme_color: "#9f5f68",
    icons: [{ src: "/favicon.ico", sizes: "any", type: "image/x-icon" }],
  };
}
