export type Lead = {
  company: string;
  industry: string;
  location: string;
  size: string;
  website: string;
  description: string;
  score: number; // fit/confidence score 0-100
  // Real-contact fields (Search Everywhere engine): only ever populated
  // from data the business itself publishes — never invented.
  email?: string;
  phone?: string;
  address?: string;
  sourceUrl?: string;
  sourceName?: string;
  // Social profile URLs the business publishes on its OWN website
  // (footer links / schema.org sameAs) — never scraped from the social
  // platforms themselves.
  socials?: string[];
  hours?: string;
  qualityFlags?: string[];
  sources?: string[]; // public sources corroborating this business
  // Map coordinates from the public listing itself (OpenStreetMap /
  // Overture Maps) — powers the dashboard map view. Absent when the
  // source row carried none; never geocoded/guessed per lead.
  lat?: number;
  lon?: number;
  distKm?: number;
};

export type Plan = "free" | "pro";

export const FREE_DAILY_LEAD_LIMIT = 30;
export const PRO_DAILY_LEAD_LIMIT = 100000; // marketed as Unlimited* (fair use)

export function sampleLeads(input: {
  industry?: string;
  location?: string;
  size?: string;
}): Lead[] {
  const industry = input.industry || "SaaS";
  const location = input.location || "United States";
  const size = input.size || "11-50";
  const names = [
    "Northwind Studio",
    "BrightPath Labs",
    "Summit Works",
    "Clearline Group",
    "Harbor & Co",
    "Vertex Partners",
    "Bluepeak Systems",
    "Atlas Ventures Co",
    "NovaGrid",
    "Pioneer Collective",
  ];
  return names.map((company, i) => ({
    company: `${company} (${industry})`,
    industry,
    location,
    size,
    website: "example.com",
    description: `Sample company-level prospect in ${industry} based in ${location}. Verify details before outreach.`,
    score: 92 - i * 3,
  }));
}
