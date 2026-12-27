import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Fraunces, IBM_Plex_Mono, Public_Sans } from "next/font/google";
import "./globals.css";
import { SITE_URL } from "@/lib/site";
import { ServiceWorkerRegistration } from "@/components/service-worker-registration";
import { ThemeProvider } from "@/components/theme-provider";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/next";

// Fraunces sets headings, Public Sans everything else, Plex Mono only the evidence marks.
const fraunces = Fraunces({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-fraunces",
});

const publicSans = Public_Sans({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-public-sans",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["500", "700"],
  display: "swap",
  preload: false,
  variable: "--font-plex-mono",
});

const DESCRIPTION =
  "A free chess training plan built from your own games, with the evidence behind every choice.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Mainline", template: "%s | Mainline" },
  description: DESCRIPTION,
  applicationName: "Mainline",
  openGraph: {
    type: "website",
    siteName: "Mainline",
    locale: "en_US",
    url: "./",
  },
  twitter: { card: "summary_large_image" },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Mainline",
  },
  icons: { icon: "/favicon.ico", apple: "/icons/mainline-192.png" },
  formatDetection: { telephone: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${fraunces.variable} ${publicSans.variable} ${plexMono.variable} scroll-smooth`}
      suppressHydrationWarning
    >
      <body className="bg-paper text-ink min-h-screen font-sans antialiased">
        <ThemeProvider>
          {children}
          <ServiceWorkerRegistration />
          {(process.env.VERCEL || process.env.NEXT_PUBLIC_VERCEL_ENV) && (
            <>
              <Analytics />
              <SpeedInsights />
            </>
          )}
        </ThemeProvider>
      </body>
    </html>
  );
}
