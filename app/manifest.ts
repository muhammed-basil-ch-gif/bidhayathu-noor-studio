import type { MetadataRoute } from "next";
import { getBrandConfig } from "@/config/brand";

export default function manifest(): MetadataRoute.Manifest {
  const brand = getBrandConfig();
  return {
    name: `${brand.brandName} AI Studio`,
    short_name: brand.brandName,
    description: brand.nicheDescription,
    start_url: "/",
    display: "standalone",
    background_color: "#090c11",
    theme_color: "#090c11",
    orientation: "any",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
  };
}
