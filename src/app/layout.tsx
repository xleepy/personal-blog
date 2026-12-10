import type { Metadata, Viewport } from "next";
import "./globals.css";
import { DesktopPage } from "@/_pages/desktop";

export const metadata: Metadata = {
  title: "My Blog 98",
  description: "A personal blog inspired by the Windows 98 desktop",
};

export const viewport: Viewport = {
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full w-full">
      <body className="win98-page min-h-full w-full">
        <DesktopPage>{children}</DesktopPage>
      </body>
    </html>
  );
}
