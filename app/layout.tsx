import type { Metadata, Viewport } from "next";
import { getBrandConfig } from "@/config/brand";
import "./globals.css";

export function generateMetadata(): Metadata {
  const brand = getBrandConfig();
  const title = `${brand.brandName} AI Studio`;

  return {
    title,
    description: brand.nicheDescription,
    applicationName: title,
    appleWebApp: {
      capable: true,
      statusBarStyle: "black-translucent",
      title: brand.brandName,
    },
    icons: {
      icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
      apple: [{ url: "/icon.svg", type: "image/svg+xml" }],
    },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#090c11",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased bg-[#090c11] text-stone-100 selection:bg-amber-300/30 selection:text-amber-100">
        {children}
      </body>
    </html>
  );
}
