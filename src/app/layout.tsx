import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Jost } from "next/font/google";
import "./globals.css";

// Downloaded at build time and served from our own site.
const cormorant = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["300", "500", "600"],
  style: ["normal", "italic"],
  variable: "--font-cormorant",
});
const jost = Jost({ subsets: ["latin"], weight: "300", variable: "--font-jost" });

export const metadata: Metadata = {
  title: "Kairoscope",
  description: "An instrument for observing the lived moment.",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Kairoscope", statusBarStyle: "black-translucent" },
  // Next.js emits only the unprefixed mobile-web-app-capable tag. Older iOS
  // versions read only the apple- one.
  other: { "apple-mobile-web-app-capable": "yes" },
  icons: {
    icon: [{ url: "/icons/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#050403",
  colorScheme: "dark",
};

/** Before the first paint. Only iPhones and iPads have navigator.standalone, and reports differ on display-mode there. */
const MARK_HOME_SCREEN = `if (navigator.standalone) document.documentElement.dataset.homeScreen = ""`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The script below adds an attribute that the server does not know of.
    <html lang="en" className={`${cormorant.variable} ${jost.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: MARK_HOME_SCREEN }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
