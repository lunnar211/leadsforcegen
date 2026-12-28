import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import {
  SEO_CITIES,
  SEO_NICHES,
  cityBySlug,
  nicheBySlug,
  formatCount,
  seoPages,
  type SeoCity,
  type SeoNiche,
} from "@/lib/seo-pages";
import { getPreviewLeadsV3, type SampleLeadRow } from "@/lib/sampleLeads";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://leadsforcegen.vercel.app";

export function generateStaticParams() {
  return seoPages().map(({ city, niche }) => ({ city: city.slug, niche: niche.slug }));
}

type Params = { city: string; niche: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { city: citySlug, niche: nicheSlug } = await params;
  const city = cityBySlug(citySlug);
  const niche = nicheBySlug(nicheSlug);
  if (!city || !niche) return {};
  const title = `${niche.plural} in ${city.name} | Verified Business Leads — LeadsForceGen`;
  const description = `Find verified ${niche.plural.toLowerCase()} in ${city.name} with phone, email, website and social links. Real businesses from public listings. Free: 30 leads a day.`;
  const url = `${SITE_URL}/leads/${city.slug}/${niche.slug}`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: "website", siteName: "LeadsForceGen" },
    twitter: { card: "summary", title, description },
  };
}

// Real preview rows for live cities only — the page shows actual
// businesses instead of asking visitors to sign up blind. `await
// connection()` opts this Suspense child OUT of prerendering: the
// 2026-12-07 Vercel build failed because the "use cache" preview
// function took too long during static generation (New York's 622k-row
// dataset), and a Suspense wrapper alone does NOT stop that — a cached
// child still prerenders. Now the static shell builds with no database
// access; the preview renders per request (first request populates the
// day-long "use cache" entry) and fails open to nothing when the
// database has no rows for this city/niche.
async function PreviewTable({ city, niche }: { city: SeoCity; niche: SeoNiche }) {
  await connection();
  const preview: SampleLeadRow[] = await getPreviewLeadsV3(city.slug, niche.canonical, 10);
  if (preview.length === 0) return null;
  return (
    <section aria-label={`Sample ${niche.plural.toLowerCase()} in ${city.name}`} className="mt-8">
      <h2 className="text-2xl font-bold tracking-tight text-fg">
        A first look: {niche.plural} in {city.name}
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        Real businesses from the live database — a preview of {niche.plural.toLowerCase()} in {city.name}.
        Sign in free to see the full list and export it.
      </p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[560px] border-collapse text-sm">
          <caption className="sr-only">
            Sample {niche.plural.toLowerCase()} in {city.name}. Real businesses from the LeadsForceGen database.
          </caption>
          <thead>
            <tr className="border-b-2 border-fg text-left font-mono text-xs uppercase tracking-[0.12em] text-muted">
              <th scope="col" className="py-3 pr-4 font-semibold">Business</th>
              <th scope="col" className="py-3 pr-4 font-semibold">Published contact</th>
              <th scope="col" className="py-3 pr-4 font-semibold">Score</th>
              <th scope="col" className="py-3 font-semibold">Source</th>
            </tr>
          </thead>
          <tbody>
            {preview.map((r) => (
              <tr key={`${r.name}-${r.contact}`} className="border-b border-border align-top">
                <td className="py-3 pr-4">
                  <span className="block font-semibold text-fg">{r.name}</span>
                  <span className="block text-xs text-muted">{r.meta}</span>
                </td>
                <td className="py-3 pr-4 font-mono text-[13px] text-fg break-words">
                  {r.phone ? <span className="block">{r.phone}</span> : null}
                  {r.email ? <span className="block">{r.email}</span> : null}
                  {r.website ? (
                    <a href={r.website} target="_blank" rel="noopener noreferrer" className="block text-accent-text underline underline-offset-2">
                      {r.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
                    </a>
                  ) : null}
                  {!r.phone && !r.email && !r.website ? r.contact : null}
                </td>
                <td className="py-3 pr-4 font-mono text-[13px] font-bold text-fg">{r.score}</td>
                <td className="py-3 text-xs leading-relaxed text-muted">{r.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted">
        Preview only — the full list, AI outreach and Excel/CSV export unlock after free sign-in. Score = published phone + email + website + source quality.
      </p>
    </section>
  );
}

export default async function SeoLeadPage({ params }: { params: Promise<Params> }) {
  const { city: citySlug, niche: nicheSlug } = await params;
  const city = cityBySlug(citySlug);
  const niche = nicheBySlug(nicheSlug);
  if (!city || !niche) notFound();

  const url = `${SITE_URL}/leads/${city.slug}/${niche.slug}`;
  const siblings = SEO_NICHES.filter((n) => n.slug !== niche.slug).slice(0, 4);
  const otherCities = SEO_CITIES.filter((c) => c.slug !== city.slug).slice(0, 4);
  // Niche counts only where a bbox was actually measured — never invented.
  const nicheCount =
    city.slug === "dubai" && niche.slug === "dentists"
      ? "480+"
      : city.slug === "kathmandu" && niche.slug === "restaurants"
        ? "2,400+"
        : null;

  const faqs = [
    {
      q: `How many ${niche.plural.toLowerCase()} are listed in ${city.name}?`,
      a: city.live
        ? `Our measured ${city.name} metro dataset (October 2026) covers ${formatCount(city.dataset)}+ businesses, including ${niche.plural.toLowerCase()} across the city${nicheCount ? ` (${nicheCount} measured in our coverage check)` : ""}. Live search returns the rows currently in the database, so coverage varies by niche.`
        : `Our ${city.name} dataset covers ${formatCount(city.dataset)} businesses across the metro area and is rolling out to live search. The search below filters it to ${niche.plural.toLowerCase()} as coverage lands.`,
    },
    {
      q: `What contact details do I get for each ${niche.singular}?`,
      a: `Every lead carries what the business itself publishes: phone, email, website, social profiles, address and opening hours where available — plus a quality score and the listing source, so you can verify before outreach.`,
    },
    {
      q: `Are these ${niche.plural.toLowerCase()} verified?`,
      a: `Leads come from licensed public business listings (Overture Maps) and the businesses' own websites — never guessed or invented. Email domains are checked for valid mail records, and every lead shows its source. We still recommend a quick verification before outreach.`,
    },
    {
      q: `How much does it cost to get ${niche.plural.toLowerCase()} in ${city.name}?`,
      a: `Free accounts get 30 leads every day, no card needed. Pro adds effectively unlimited searches plus CSV, Excel, PDF and JSON export and AI outreach messages.`,
    },
  ];

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };
  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
      { "@type": "ListItem", position: 2, name: "Leads", item: `${SITE_URL}/leads` },
      { "@type": "ListItem", position: 3, name: city.name, item: `${SITE_URL}/leads/${city.slug}` },
      { "@type": "ListItem", position: 4, name: niche.plural, item: url },
    ],
  };

  return (
    <div className="mx-auto w-full max-w-[900px] px-4 py-8 sm:py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }} />
      <nav aria-label="Breadcrumb" className="text-sm text-muted">
        <Link href="/" className="underline">Home</Link>
        {" / "}
        <Link href="/dashboard" className="underline">Leads</Link>
        {" / "}
        <span>{city.name}</span>
        {" / "}
        <span className="text-fg">{niche.plural}</span>
      </nav>

      <h1 className="mt-5 text-3xl font-extrabold tracking-tight text-fg sm:text-4xl">
        {niche.plural} in {city.name} — Verified Business Leads
      </h1>
      <p className="mt-3 text-base leading-relaxed text-muted">
        {city.live ? (
          <>
            Search {niche.plural.toLowerCase()} in {city.name} from our live database.
            Our measured metro dataset covers {formatCount(city.dataset)}+ businesses{nicheCount ? `, including ${nicheCount} ${niche.plural.toLowerCase()}` : ""} (October 2026); live coverage varies by niche.
            Every lead shows phone, email, website and social links the business itself publishes — scored and ready to verify.
          </>
        ) : (
          <>
            Our {city.name} dataset covers {formatCount(city.dataset)} businesses across the metro area and is rolling out
            to live search, city by city. The search below will return {niche.plural.toLowerCase()} here as soon as this
            city&apos;s data goes live — every lead with phone, email, website and social links.
          </>
        )}
      </p>

      {city.live && (
        <Suspense fallback={null}>
          <PreviewTable city={city} niche={niche} />
        </Suspense>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="card p-5">
          <p className="text-2xl font-extrabold text-fg">{formatCount(city.dataset)}+</p>
          <p className="mt-1 text-sm text-muted">Businesses in our measured {city.name} dataset (Oct 2026)</p>
        </div>
        <div className="card p-5">
          <p className="text-2xl font-extrabold text-fg">Phone · Email · Web</p>
          <p className="mt-1 text-sm text-muted">Plus socials, address and hours where published</p>
        </div>
        <div className="card p-5">
          <p className="text-2xl font-extrabold text-fg">100% public sources</p>
          <p className="mt-1 text-sm text-muted">Licensed listings + businesses&apos; own websites — never invented</p>
        </div>
      </div>

      <h2 className="mt-8 text-2xl font-bold tracking-tight text-fg">What each lead includes</h2>
      <ul className="mt-3 space-y-2 text-sm text-fg">
        {[
          `Business name, category and address in ${city.name}`,
          "Phone and email the business publishes, with the email domain mail-checked",
          "Website and social profiles (Facebook, Instagram, LinkedIn, YouTube, TikTok, X)",
          "A quality score and the listing source, so you can verify before outreach",
          "One-click export to CSV, Excel, PDF or JSON (Pro)",
        ].map((item) => (
          <li key={item} className="flex gap-2">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="mt-[3px] shrink-0 text-success" aria-hidden="true"><path d="m4.5 12.5 5 5 10-11" /></svg>
            {item}
          </li>
        ))}
      </ul>

      <h2 className="mt-8 text-2xl font-bold tracking-tight text-fg">How it works</h2>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-fg">
        <li>Search {niche.plural.toLowerCase()} in {city.name} — type the profession in plain words, any wording works.</li>
        <li>Review scored leads with their published contacts and sources.</li>
        <li>Export the list or generate an AI outreach message (with an opt-out line) for each lead.</li>
      </ol>

      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/dashboard" className="btn-cta px-6">
          Search {niche.plural} in {city.name}
        </Link>
        <Link href="/signup" className="btn-primary px-6">
          Create free account
        </Link>
      </div>
      <p className="mt-3 text-xs text-muted">Free plan: 30 leads a day, no card needed. Pro: effectively unlimited searches + exports.</p>

      <h2 className="mt-10 text-2xl font-bold tracking-tight text-fg">Frequently asked questions</h2>
      <div className="mt-4 space-y-4">
        {faqs.map((f) => (
          <div key={f.q} className="card p-5">
            <h3 className="font-semibold text-fg">{f.q}</h3>
            <p className="mt-1 text-sm leading-relaxed text-muted">{f.a}</p>
          </div>
        ))}
      </div>

      <h2 className="mt-10 text-xl font-bold tracking-tight text-fg">More {niche.plural.toLowerCase()} and cities</h2>
      <div className="mt-3 flex flex-wrap gap-2">
        {siblings.map((n) => (
          <Link key={n.slug} href={`/leads/${city.slug}/${n.slug}`} className="btn-ghost text-sm">
            {n.plural} in {city.name}
          </Link>
        ))}
        {otherCities.map((c) => (
          <Link key={c.slug} href={`/leads/${c.slug}/${niche.slug}`} className="btn-ghost text-sm">
            {niche.plural} in {c.name}
          </Link>
        ))}
      </div>
    </div>
  );
}
