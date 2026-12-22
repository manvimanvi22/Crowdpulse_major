import type { Metadata, Viewport } from "next";
import "@fontsource/public-sans/400.css";
import "@fontsource/public-sans/500.css";
import "@fontsource/public-sans/600.css";
import "@fontsource/barlow-semi-condensed/500.css";
import "@fontsource/barlow-semi-condensed/600.css";
import "@fontsource/barlow-semi-condensed/700.css";
import "./globals.css";

// When you deploy, set NEXT_PUBLIC_SITE_URL to your real address (for example https://crowdpulse.example.com)
// so the share picture gets a full web address.
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
const TITLE = "CrowdPulse | Telangana Control Room";
const DESCRIPTION = "Secure crowd analytics and decision support for venue control rooms";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: TITLE,
  description: DESCRIPTION,
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    siteName: "CrowdPulse",
    type: "website",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "CrowdPulse" }],
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
    images: ["/og-image.png"],
  },
  icons: {
    icon: [
      { url: "/clear-icon.png", type: "image/png", sizes: "512x512" },
      { url: "/clear-favicon.ico", sizes: "48x48" },
    ],
    apple: [{ url: "/light-apple-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

// Runs before first paint so there is no light/dark flash. Saved choice wins, default is dark (control room).
const THEME_INIT = `(function(){try{var t=localStorage.getItem('cp-theme');if(t!=='light'&&t!=='dark'){t='dark'}document.documentElement.setAttribute('data-theme',t)}catch(e){document.documentElement.setAttribute('data-theme','dark')}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
      </head>
      <body className="min-h-screen bg-canvas font-sans text-ink antialiased">{children}</body>
    </html>
  );
}
