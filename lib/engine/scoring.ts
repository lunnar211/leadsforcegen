// Single lead-score formula for search, stored samples and website
// extraction. Weights sum to exactly 100 when every signal is present,
// so the score cannot saturate: a lead with no published email tops
// out at 70 (no email 20, no domain match 5, no MX bonus 5), and a
// lead with no phone tops out at 80. The previous weights summed to
// ~128 and double-counted contacts, so almost every lead capped at
// 100 even with no email (27 Dec 2026 health check).
export type ScoreSignals = {
  address?: boolean;
  phone?: boolean;
  email?: boolean;
  website?: boolean; // present (stored) or verified live (search)
  emailDomainMatch?: boolean;
  structured?: boolean;
  socials?: boolean;
  confidence?: number; // 0..1 listing-source confidence
  precise?: boolean; // canonical category/tag match
  distKm?: number;
  hours?: boolean;
  emailMxVerified?: boolean;
};

export function leadScore(s: ScoreSignals): number {
  let score = 5; // real business name from a public source
  if (s.address) score += 10;
  if (s.phone) score += 20;
  if (s.email) score += 20;
  if (s.website) score += 10;
  if (s.email && s.emailDomainMatch) score += 5;
  if (s.structured) score += 5;
  if (s.socials) score += 5;
  if (s.confidence) score += Math.round(Math.min(1, Math.max(0, s.confidence)) * 5);
  if (s.precise) score += 5;
  if (s.distKm !== undefined) {
    if (s.distKm <= 1) score += 3;
    else if (s.distKm <= 5) score += 2;
    else if (s.distKm <= 15) score += 1;
  }
  if (s.hours) score += 2;
  if (s.email && s.emailMxVerified) score += 5;
  return Math.min(100, score);
}
