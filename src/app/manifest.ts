import type { MetadataRoute } from "next";

/** Lets "Add to Home Screen" open Ventil full screen, like an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Ventil",
    short_name: "Ventil",
    description: "Répartition mensuelle de la trésorerie entre les poches TVA, URSSAF et IS/CFE.",
    start_url: "/",
    display: "standalone",
    background_color: "#171b1a",
    theme_color: "#017363",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
