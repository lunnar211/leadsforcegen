import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Plus_Jakarta_Sans, Fraunces, IBM_Plex_Mono, Noto_Sans_Arabic, Noto_Sans_Devanagari } from "next/font/google";
import "./globals.css";
import Nav from "@/components/Nav";
import SiteBanner from "@/components/SiteBanner";
import CookieConsent, { CookieChoicesButton } from "@/components/CookieConsent";
import PosthogAnalytics from "@/components/PosthogAnalytics";

// Typography per the LeadsForceGen design system (UI/UX Pro Max):
// Plus Jakarta Sans — friendly, modern SaaS.
// Ledger redesign (2026-11-18): Fraunces (display serif) for
// headlines + IBM Plex Mono for data (scores, counts, phone numbers).
const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-jakarta",
});
const fraunces = Fraunces({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-fraunces",
});
// Business names are worldwide (any-country search): Arabic (Dubai,
// Karachi) and Devanagari (Kathmandu) names rendered as empty boxes on
// browsers without those fonts (daily audit 2026-12-16/17). Self-hosted
// via next/font, so no external font request at runtime.
const notoArabic = Noto_Sans_Arabic({
  subsets: ["arabic"],
  display: "swap",
  variable: "--font-arabic",
});
const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  display: "swap",
  variable: "--font-devanagari",
});
const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
  variable: "--font-plex-mono",
});

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://leadsforcegen.vercel.app";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f4ec" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0b0f" },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "LeadsForceGen — AI Lead Generation Tool | Find B2B Leads",
    template: "%s | LeadsForceGen",
  },
  description:
    "Find verified B2B leads by industry and city — phone, email, website and social links included. Free: 30 leads a day. Pro: unlimited searches + exports. Created and owned by Dipesh Karki from Nepal.",
  keywords: [
    "lead generation tool",
    "AI lead generation",
    "B2B leads",
    "find business leads",
    "sales leads generator",
    "LeadsForceGen",
  ],
  applicationName: "LeadsForceGen",
  authors: [{ name: "Dipesh Karki", url: "https://github.com/lunnar211" }],
  creator: "Dipesh Karki",
  publisher: "Dipesh Karki",
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
  openGraph: {
    type: "website",
    siteName: "LeadsForceGen",
    title: "LeadsForceGen — AI Lead Generation Tool",
    description:
      "Find verified B2B leads by industry and city — phone, email, website and social links included. Free: 30 leads a day. Created and owned by Dipesh Karki from Nepal.",
    url: SITE_URL,
    images: [{ url: "/og.jpg", width: 1200, height: 630, alt: "LeadsForceGen — verified B2B leads" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "LeadsForceGen — AI Lead Generation Tool",
    description:
      "Find verified B2B leads by industry and city. Free: 30 leads a day. Pro: unlimited searches + exports. Created and owned by Dipesh Karki from Nepal.",
    images: ["/og.jpg"],
  },
};

// Structured data: helps search engines understand the product (and
// qualifies the site for rich results). Kept factual — no invented
// ratings, reviews, or social profiles.
const OWNER = { "@type": "Person", name: "Dipesh Karki", url: "https://github.com/lunnar211", sameAs: ["https://github.com/lunnar211"] };
const ORG_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "LeadsForceGen",
  url: SITE_URL,
  logo: `${SITE_URL}/icon.svg`,
  description:
    "AI lead generation tool that finds verified B2B business leads by industry and city from public listings and businesses' own websites. Created and owned by Dipesh Karki from Nepal.",
  founder: OWNER,
  owner: OWNER,
};
const WEBSITE_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "LeadsForceGen",
  url: SITE_URL,
  author: OWNER,
  creator: OWNER,
  publisher: OWNER,
};
const APP_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "LeadsForceGen",
  url: SITE_URL,
  applicationCategory: "BusinessApplication",
  operatingSystem: "Any (web browser)",
  description:
    "AI lead generation tool created and owned by Dipesh Karki from Nepal. Find verified B2B leads by industry and city from public listings.",
  author: OWNER,
  creator: OWNER,
  publisher: OWNER,
  offers: [
    { "@type": "Offer", name: "Free", price: "0", priceCurrency: "USD", url: `${SITE_URL}/pricing` },
    { "@type": "Offer", name: "Pro", price: "19", priceCurrency: "USD", url: `${SITE_URL}/pricing` },
  ],
};

// Runs before first paint: applies the saved theme (or the OS preference)
// so there is no flash or layout shift.
const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("lfg-theme");if(t!=="light"&&t!=="dark"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";}document.documentElement.dataset.theme=t;}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${jakarta.variable} ${fraunces.variable} ${plexMono.variable} ${notoArabic.variable} ${notoDevanagari.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ORG_JSON_LD) }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(WEBSITE_JSON_LD) }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(APP_JSON_LD) }} />
        {/* AdSense connect snippet (verification only — no ad units; shows no ads until Google approves the account). */}
        <script
          async
          src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-2231619318636842"
          crossOrigin="anonymous"
        />
      </head>
      <body className="min-h-[100dvh] flex flex-col bg-bg text-fg font-sans antialiased">
        <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-4 focus:py-2 focus:font-semibold focus:text-accent-fg">
          Skip to content
        </a>
        <SiteBanner />
        <Nav />
        <main id="main-content" className="flex-1 w-full">{children}</main>
        <footer className="border-t border-border bg-surface safe-b">
          <div className="mx-auto grid w-full max-w-[1200px] gap-8 px-4 py-10 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="font-bold text-fg">LeadsForceGen</p>
              <p className="mt-2 max-w-xs text-sm leading-relaxed text-muted">Real business leads from public data — searched, scored and exported in minutes. Verify a business before outreach.</p>
            </div>
            <nav aria-label="Product">
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted">Product</p>
              <ul className="mt-3 space-y-2 text-sm">
                <li><a className="text-muted hover:text-fg" href="/dashboard">Dashboard</a></li>
                <li><a className="text-muted hover:text-fg" href="/browse">Browse</a></li>
                <li><a className="text-muted hover:text-fg" href="/how-it-works">How it works</a></li>
                <li><Link className="text-muted hover:text-fg" href="/blog">Blog</Link></li>
                <li><a className="text-muted hover:text-fg" href="/bulk-email">Bulk Email</a></li>
                <li><a className="text-muted hover:text-fg" href="/pricing">Pricing</a></li>
                <li><a className="text-muted hover:text-fg" href="/signup">Start free</a></li>
                <li><a className="text-muted hover:text-fg" href="/checkout">Go Pro — $19/mo</a></li>
              </ul>
            </nav>
            <nav aria-label="Legal">
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted">Legal</p>
              <ul className="mt-3 space-y-2 text-sm">
                <li><a className="text-muted hover:text-fg" href="/about">About</a></li>
                <li><Link className="text-muted hover:text-fg" href="/contact">Contact</Link></li>
                <li><a className="text-muted hover:text-fg" href="/privacy">Privacy</a></li>
                <li><a className="text-muted hover:text-fg" href="/terms">Terms</a></li>
                <li><a className="text-muted hover:text-fg" href="/unsubscribe">Remove a business</a></li>
                <li><CookieChoicesButton /></li>
              </ul>
            </nav>
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted">Data</p>
              <p className="mt-3 text-sm leading-relaxed text-muted">Built on Overture Maps, OpenStreetMap and the public websites of the businesses themselves. No social scraping, no personal data.</p>
            </div>
          </div>
          <div className="border-t border-border py-4 text-center text-xs text-muted">© 2026 LeadsForceGen. Created and owned by Dipesh Karki from Nepal. All rights reserved.</div>
        </footer>
        <CookieConsent />
        <PosthogAnalytics />
      </body>
    </html>
  );
}
