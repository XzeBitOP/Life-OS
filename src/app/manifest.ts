import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LIFE OS",
    short_name: "LIFE OS",
    description: "Personal discipline and accountability system.",
    start_url: "/",
    display: "standalone",
    background_color: "#03060d",
    theme_color: "#03060d",
    orientation: "portrait",
    shortcuts: [
      {
        name: "Craving SOS",
        short_name: "SOS",
        description: "Start the breathing quest",
        url: "/sos",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }],
      },
    ],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
