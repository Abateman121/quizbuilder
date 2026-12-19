import type { Metadata } from "next";
// Fonts are bundled (no Google download at build time: works in CI, Docker and offline).
import "@fontsource-variable/inter/index.css";
import "@fontsource/bricolage-grotesque/latin-500.css";
import "@fontsource/bricolage-grotesque/latin-600.css";
import "@fontsource/bricolage-grotesque/latin-700.css";
import "@fontsource/bricolage-grotesque/latin-800.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import "@fontsource/jetbrains-mono/latin-700.css";
import "./globals.css";
import "katex/dist/katex.min.css";
import { ToastProvider } from "@/components/Toast";

export const metadata: Metadata = {
  title: "QuizBuilder",
  description: "Online assessment platform",
  icons: {
    icon: [
      { url: "/icon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/icon-192.png",
  },
  openGraph: {
    title: "QuizBuilder",
    description: "Online assessment platform",
    images: [{ url: "/logo-1200.png", width: 1200, height: 628 }],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
