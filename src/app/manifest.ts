import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Kita Pesan",
    short_name: "Kita Pesan",
    description:
      "Pesan antar makanan lokal dari warung dan restoran terdekat.",
    start_url: "/",
    display: "standalone",
    background_color: "#FFFFFF",
    theme_color: "#F7C927",
    icons: [
      {
        src: "/brand/kita-pesan-mark.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
