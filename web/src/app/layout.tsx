import type { Metadata, Viewport } from "next";
import { preload } from "react-dom";
import "./globals.css";

// The product's final name is not chosen yet (plan section 11): no brand name is
// shown anywhere. When it is, add it here once, e.g. template: "%s | <name>".
export const metadata: Metadata = {
  title: { default: "منيو إلكتروني ونداء العميل", template: "%s" },
  description: "منيو إلكتروني ونداء العميل لما يجهز طلبه",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0f766e",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  // Both files are needed on every page (Arabic text, and Latin digits for order
  // numbers); fetching them early avoids a visible swap from the fallback font.
  preload("/fonts/readex-pro-arabic.woff2", { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  preload("/fonts/readex-pro-latin.woff2", { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  return (
    <html lang="ar" dir="rtl" className="h-full antialiased">
      <body className="flex min-h-full flex-col bg-zinc-50 text-zinc-900">{children}</body>
    </html>
  );
}
