import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/app",
    name: "Kairoscope",
    short_name: "Kairoscope",
    description: "An instrument for observing the lived moment.",
    start_url: "/app",
    scope: "/app",
    display: "standalone",
    background_color: "#050403",
    theme_color: "#050403",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
