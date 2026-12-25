import type { Metadata, Viewport } from "next";
import { Orbitron, Outfit } from "next/font/google";
import { AppFrame } from "@/components/app-frame";
import "./globals.css";

const display = Orbitron({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["500", "700"],
});

const body = Outfit({
  variable: "--font-body",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "LIFE OS",
  description: "Personal discipline, transformation, and accountability system.",
  applicationName: "LIFE OS",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "LIFE OS",
  },
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#03060d",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body>
        <AppFrame>{children}</AppFrame>
      </body>
    </html>
  );
}
