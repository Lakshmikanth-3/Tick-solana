import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";
import { THEME_BOOTSTRAP } from "@/lib/useTheme";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const DESCRIPTION =
  "Will SOL be above this price thirty seconds from now? Take a side from ten cents. The window closes, anyone can settle it, and the winning side splits the pot — all in one Anchor program on Solana.";

export const metadata: Metadata = {
  metadataBase: new URL("https://tick-solana.vercel.app"),
  // What a shared link shows; the image is app/opengraph-image.png.
  openGraph: { type: "website", siteName: "Tick", title: "Tick | A thirty-second prediction market on Solana", description: DESCRIPTION },
  twitter: { card: "summary_large_image" },
  applicationName: "Tick",
  appleWebApp: { capable: true, title: "Tick", statusBarStyle: "black-translucent" },
  icons: { apple: "/icons/apple-touch-icon.png" },
  title: "Tick | A thirty-second prediction market on Solana",
  description: DESCRIPTION,
};

export const viewport: Viewport = {
  themeColor: "#f4f3ed",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The bootstrap script in <head> sets data-theme on this element before React
    // hydrates, so the server HTML and the live DOM differ here by design.
    // suppressHydrationWarning covers this element's own attributes only, not its subtree.
    <html
      lang="en"
      suppressHydrationWarning
      data-scroll-behavior="smooth"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        {/* Applies the stored theme before first paint. Deferring this to React would
            show the light theme for a frame and then swap, which is the flash users
            notice far more than the theme itself. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
      </head>
      <body className="min-h-full">
        <a className="skip-link" href="#main-content">Skip to content</a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
