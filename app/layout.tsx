import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Bidhayathu Noor AI Studio",
  description: "Serverless AI Marketing Intelligence Studio",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased bg-neutral-950 text-neutral-100">
        {children}
      </body>
    </html>
  );
}
